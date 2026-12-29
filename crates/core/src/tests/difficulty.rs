//! 難易度の回帰テスト（`docs/testing.md` の 6）。
//!
//! 機械的に線を引くだけのプレイヤーで、クリア率の傾向を確かめる。
//! プロトタイプの `tools/balance-sim.js` と同じ打ち方をする。
//! 結果の表は `cargo test -p factory-core 難易度 -- --nocapture` で見られる。

use std::cmp::Reverse;
use std::sync::LazyLock;
use std::thread;

use crate::config::GameConfig;
use crate::difficulty::Difficulty;
use crate::line::Line;
use crate::node::{Node, NodeId, NodeKind};
use crate::state::{Game, Phase};
use crate::step::TICK_SECONDS;
use crate::upgrade::Upgrade;

/// 試すシードの数。
const SEEDS: u64 = 60;
/// 決着しないとみなす、ゲーム内の時間（秒）。
const TIME_LIMIT: f64 = 3600.0;
/// これを下回ったら、カイゼンでコンベア増強を選ぶ残量。
const LOW_STOCK: u32 = 35;

#[derive(Debug, Clone, Copy)]
struct Player {
    name: &'static str,
    /// 1手を打つ間隔（秒）。`None` なら何もしない。
    interval: Option<f64>,
    picks: Picks,
}

/// カイゼンの選び方。どれも、選べなければコンベア増強にする。
#[derive(Debug, Clone, Copy)]
enum Picks {
    /// 提示されたら、いつもこれを選ぶ。
    Always(Upgrade),
    /// 残量に余裕があれば、工程スピードUPを選ぶ。
    BoostIfRich,
}

const IDLE: Player = Player {
    name: "放置",
    interval: None,
    picks: Picks::Always(Upgrade::ConveyorStock),
};
const SLOW: Player = Player {
    name: "6秒に1手",
    interval: Some(6.0),
    picks: Picks::Always(Upgrade::ConveyorStock),
};

impl Player {
    /// 決着するか時間切れになるまで遊び、最後の状態とかかった秒数を返す。
    fn play(self, config: &GameConfig, stage: usize, seed: u64) -> (Game, f64) {
        let mut game = Game::new(config, &config.stages[stage].id, seed).unwrap();
        let seconds = self.finish(&mut game, TIME_LIMIT);
        (game, seconds)
    }

    /// 決着するか `limit` 秒が過ぎるまで遊び、かかった秒数を返す。
    fn finish(self, game: &mut Game, limit: f64) -> f64 {
        let mut seconds = 0.0;
        let mut wait = 0.0;
        while seconds < limit {
            match game.phase() {
                Phase::Playing => {}
                Phase::Upgrade => {
                    let upgrade = self.pick(game);
                    game.choose_upgrade(upgrade).unwrap();
                    continue;
                }
                Phase::Clear | Phase::GameOver => break,
            }
            game.step();
            seconds += TICK_SECONDS;
            wait -= TICK_SECONDS;
            if let Some(interval) = self.interval.filter(|_| wait <= 0.0) {
                wait = interval;
                act(game);
            }
        }
        seconds
    }

    fn pick(self, game: &Game) -> Upgrade {
        let wanted = match self.picks {
            Picks::Always(upgrade) => upgrade,
            Picks::BoostIfRich if game.conveyor_stock() >= LOW_STOCK => Upgrade::ProcessBoost,
            Picks::BoostIfRich => Upgrade::ConveyorStock,
        };
        if game.offers().contains(&wanted) {
            wanted
        } else {
            Upgrade::ConveyorStock
        }
    }
}

/// 撤去中でないラインを、`filter` で数える。
fn count_lines(game: &Game, filter: impl Fn(&Line) -> bool) -> usize {
    let active = game.lines().iter().filter(|line| !line.draining);
    active.filter(|line| filter(line)).count()
}

fn outgoing(game: &Game, node: &NodeId) -> usize {
    count_lines(game, |line| line.from == *node)
}

/// 最もよさそうなラインを1本引く。引けなければ、1本外してつなぎ替えに備える。
fn act(game: &mut Game) {
    if game.phase() != Phase::Playing {
        return;
    }
    let mut best: Option<(i64, NodeId, NodeId)> = None;
    for from in game.nodes() {
        for to in game.nodes() {
            // 残量が 0 で済むのは撤去の取り消しなので、対象にしない
            let Ok(cost @ 1..) = game.check_connection(&from.id, &to.id) else {
                continue;
            };
            let Some(score) = score(game, from, to) else {
                continue;
            };
            let score = score - i64::from(cost) * 4;
            if best.as_ref().is_none_or(|(highest, ..)| score > *highest) {
                best = Some((score, from.id.clone(), to.id.clone()));
            }
        }
    }
    if let Some((_, from, to)) = best {
        game.connect(&from, &to).unwrap();
        return;
    }

    let stranded = game.nodes().iter().any(|node| {
        node.kind != NodeKind::Shipping && !node.output.is_empty() && outgoing(game, &node.id) == 0
    });
    if stranded {
        // 分岐しているラインのうち、最も長いものを外す
        let spare = game
            .lines()
            .iter()
            .filter(|line| !line.draining && outgoing(game, &line.from) > 1)
            .min_by_key(|line| Reverse(line.cost))
            .map(|line| line.id);
        if let Some(line) = spare {
            game.remove(line).unwrap();
        }
    }
}

/// ラインを引く価値。引く理由がなければ `None`。
fn score(game: &Game, from: &Node, to: &Node) -> Option<i64> {
    let waiting = from.output.len() as i64;
    let stored = to.stored() as i64;
    let incoming = count_lines(game, |line| line.to == to.id) as i64;
    if outgoing(game, &from.id) == 0 {
        Some(1000 - stored * 20)
    } else if waiting >= 3 && stored < i64::from(to.max_cap) - 2 {
        Some(500 + waiting * 10 - incoming * 60)
    } else if incoming == 0 && waiting >= 1 {
        Some(300)
    } else {
        None
    }
}

/// 1つのステージを `SEEDS` 回遊び、結果を返す。
fn play_stage(config: &GameConfig, stage: usize, player: Player) -> Vec<(Game, f64)> {
    let threads = thread::available_parallelism().map_or(1, |n| n.get() as u64);
    thread::scope(|scope| {
        let workers: Vec<_> = (0..threads)
            .map(|worker| {
                scope.spawn(move || {
                    (worker..SEEDS)
                        .step_by(threads as usize)
                        .map(|i| player.play(config, stage, 1000 + i * 7331))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|worker| worker.join().unwrap())
            .collect()
    })
}

/// 全ステージを `SEEDS` 回ずつ遊び、ステージごとの結果を返す。
fn play_all(difficulty: Difficulty, player: Player) -> Vec<Vec<(Game, f64)>> {
    let config = GameConfig::embedded(difficulty).unwrap();
    let results: Vec<Vec<_>> = (0..config.stages.len())
        .map(|stage| play_stage(&config, stage, player))
        .collect();
    for (stage, games) in config.stages.iter().zip(&results) {
        let mut times: Vec<f64> = games
            .iter()
            .filter(|(game, _)| game.phase() == Phase::Clear)
            .map(|(_, seconds)| *seconds)
            .collect();
        times.sort_by(f64::total_cmp);
        println!(
            "{:?} {} {}: クリア {}/{SEEDS}、中央値 {:?} 秒",
            config.difficulty,
            stage.name,
            player.name,
            times.len(),
            times.get(times.len() / 2).map(|seconds| seconds.round())
        );
    }
    results
}

fn count_phase(games: &[(Game, f64)], phase: Phase) -> u64 {
    games
        .iter()
        .filter(|(game, _)| game.phase() == phase)
        .count() as u64
}

/// 6秒に1手のプレイヤーが、難易度ごとに、各ステージをクリアした回数。
static SLOW_CLEARS: LazyLock<[Vec<u64>; 2]> = LazyLock::new(|| {
    Difficulty::ALL.map(|difficulty| {
        play_all(difficulty, SLOW)
            .iter()
            .map(|games| {
                let clears = count_phase(games, Phase::Clear);
                assert_eq!(
                    clears + count_phase(games, Phase::GameOver),
                    SEEDS,
                    "未決着がある"
                );
                clears
            })
            .collect()
    })
});

#[test]
fn 難易度_放置すると全ステージで必ずゲームオーバーになる() {
    for difficulty in Difficulty::ALL {
        for games in play_all(difficulty, IDLE) {
            assert_eq!(count_phase(&games, Phase::GameOver), SEEDS);
        }
    }
}

/// 限界に挑戦のゲームが、終わったとみなせるまでに待つ、クリアからの時間（秒）。
const CHALLENGE_LIMIT: f64 = 4500.0;

#[test]
fn 難易度_限界に挑戦は_必ずパンクで終わる() {
    // ふだんの下限のままだと終わらないことがある打ち方
    let player = Player {
        name: "3秒に1手",
        interval: Some(3.0),
        picks: Picks::BoostIfRich,
    };
    for difficulty in Difficulty::ALL {
        let config = GameConfig::embedded(difficulty).unwrap();
        thread::scope(|scope| {
            for stage in 0..config.stages.len() {
                for seed in 0..4 {
                    let config = &config;
                    scope.spawn(move || {
                        let (mut game, _) = player.play(config, stage, 1000 + seed * 7331);
                        if game.phase() != Phase::Clear {
                            return;
                        }
                        game.start_challenge().unwrap();
                        let seconds = player.finish(&mut game, CHALLENGE_LIMIT);
                        assert_eq!(game.phase(), Phase::GameOver, "{seconds} 秒");
                        assert!(game.shipped_count() >= config.stages[stage].target_shipped);
                    });
                }
            }
        });
    }
}

#[test]
fn 難易度_ステージ1は6秒に1手で9割以上クリアできる() {
    for clears in &*SLOW_CLEARS {
        assert!(clears[0] * 10 >= SEEDS * 9, "{clears:?}");
    }
}

#[test]
fn 難易度_クリア率はステージが進むほど下がる() {
    for clears in &*SLOW_CLEARS {
        assert!(clears.is_sorted_by(|a, b| a > b), "{clears:?}");
    }
}

#[test]
fn 難易度_ステージ2からは_難のほうがクリアしにくく_クリアはできる() {
    let [easy, hard] = &*SLOW_CLEARS;
    for stage in 1..easy.len() {
        assert!((1..easy[stage]).contains(&hard[stage]), "{easy:?} {hard:?}");
    }
}

#[test]
fn 難易度_どのカイゼンを選び続けても_クリア率に大きな差がない() {
    let others = [
        Upgrade::ExpressBelt,
        Upgrade::ProcessBoost,
        Upgrade::BufferExpand,
        Upgrade::ExtraTruck,
    ];
    // ステージ1はどれを選んでもクリアでき、3はクリアが少なくて差が見えない
    let stage = 1;
    for (difficulty, slow) in Difficulty::ALL.into_iter().zip(&*SLOW_CLEARS) {
        let config = GameConfig::embedded(difficulty).unwrap();
        for upgrade in others {
            let player = Player {
                picks: Picks::Always(upgrade),
                ..SLOW
            };
            let clears = count_phase(&play_stage(&config, stage, player), Phase::Clear);
            let steady = slow[stage];
            println!(
                "{difficulty:?} {upgrade:?}: クリア {clears}/{SEEDS}（増強だけなら {steady}）"
            );
            assert!(
                clears * 10 >= steady * 6,
                "{difficulty:?} {upgrade:?}: {clears} / {steady}"
            );
        }
    }
}
