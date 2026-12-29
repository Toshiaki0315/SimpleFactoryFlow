//! 必ず守る不変条件（`docs/testing.md` の 4）を、乱数で作った操作列で確かめる。
//!
//! 結果が毎回同じになるように、乱数のシードは固定する。広く探すときは環境変数で変える。
//! `PROPTEST_RNG_SEED=2 PROPTEST_CASES=2000 cargo test -p factory-core 不変条件`

use std::cell::Cell;
use std::collections::HashSet;

use proptest::prelude::*;
use proptest::sample::{Index, select};
use proptest::test_runner::{RngSeed, TestCaseResult, TestRunner};

use crate::config::GameConfig;
use crate::difficulty::Difficulty;
use crate::node::{Node, NodeId};
use crate::removal::Removal;
use crate::spawn::Upcoming;
use crate::state::{Game, GameError, Phase};
use crate::tests::in_transit;
use crate::upgrade::Upgrade;

#[derive(Debug, Clone)]
enum Op {
    /// 指定した刻みだけ進める。
    Step(u32),
    /// どれでもよい2つのノードをつなごうとする。
    Connect(Index, Index),
    /// つなげる組み合わせから選んでつなぐ。撤去中なら取り消しになる。
    ConnectAllowed(Index),
    Remove(Index),
    Choose(Upgrade),
    /// クリアのあと、限界に挑戦する。
    Challenge,
}

/// 週末、終了、接続数の上限が起きやすいように、数値を小さくしたゲームと操作列。
#[derive(Debug, Clone)]
struct Case {
    seed: u64,
    difficulty: Difficulty,
    stage: usize,
    day_seconds: f64,
    spawn_seconds: f64,
    overflow_duration: f64,
    target_shipped: u32,
    max_connections: u32,
    ops: Vec<Op>,
}

fn op() -> impl Strategy<Value = Op> {
    let upgrade = select(vec![
        Upgrade::ConveyorStock,
        Upgrade::ExpressBelt,
        Upgrade::ProcessBoost,
        Upgrade::BufferExpand,
        Upgrade::ExtraTruck,
    ]);
    prop_oneof![
        4 => (1..60_u32).prop_map(Op::Step),
        2 => any::<(Index, Index)>().prop_map(|(from, to)| Op::Connect(from, to)),
        3 => any::<Index>().prop_map(Op::ConnectAllowed),
        2 => any::<Index>().prop_map(Op::Remove),
        2 => upgrade.prop_map(Op::Choose),
        2 => Just(Op::Challenge),
    ]
}

fn case() -> impl Strategy<Value = Case> {
    (
        any::<u64>(),
        select(Difficulty::ALL.to_vec()),
        0..3_usize,
        0.5..6.0,
        1.0..24.0,
        1.0..25.0,
        1..25_u32,
        3..13_u32,
        prop::collection::vec(op(), 1..200),
    )
        .prop_map(
            |(
                seed,
                difficulty,
                stage,
                day_seconds,
                spawn_seconds,
                overflow_duration,
                target_shipped,
                max_connections,
                ops,
            )| {
                Case {
                    seed,
                    difficulty,
                    stage,
                    day_seconds,
                    spawn_seconds,
                    overflow_duration,
                    target_shipped,
                    max_connections,
                    ops,
                }
            },
        )
}

/// 操作列の中で起きたことの回数。
#[derive(Debug, Default)]
struct Seen {
    weekend: Cell<u32>,
    clear: Cell<u32>,
    game_over: Cell<u32>,
    drained: Cell<u32>,
    cancelled: Cell<u32>,
    spawned: Cell<u32>,
    challenged: Cell<u32>,
    full: Cell<u32>,
    limited: Cell<u32>,
}

fn count(cell: &Cell<u32>) {
    cell.set(cell.get() + 1);
}

/// 進行中のゲームと、これまでに渡された残量の合計。
struct Play<'a> {
    game: Game,
    granted: u32,
    seen: &'a Seen,
}

impl<'a> Play<'a> {
    fn start(case: &Case, seen: &'a Seen) -> Self {
        let mut config = GameConfig::embedded(case.difficulty).unwrap();
        config.balance.day_seconds = case.day_seconds;
        config.balance.node_spawn_interval_seconds = case.spawn_seconds;
        config.balance.node_spawn_interval_min = case.spawn_seconds;
        config.balance.overflow_duration = case.overflow_duration;
        // 初期ラインを引ける数までは残す
        let initial = config.initial_connections.len() as u32;
        config.balance.initial_max_connections = case.max_connections.max(initial);
        let stage = &mut config.stages[case.stage];
        stage.target_shipped = case.target_shipped;
        let stage = stage.id.clone();
        Self {
            game: Game::new(&config, &stage, case.seed).unwrap(),
            granted: config.balance.initial_conveyor_stock,
            seen,
        }
    }

    fn apply(&mut self, op: &Op) -> TestCaseResult {
        let ids: Vec<NodeId> = self.game.nodes().iter().map(|n| n.id.clone()).collect();
        match op {
            Op::Step(ticks) => {
                for _ in 0..*ticks {
                    self.step()?;
                }
            }
            Op::Connect(from, to) => self.connect(from.get(&ids), to.get(&ids))?,
            Op::ConnectAllowed(index) => {
                let allowed: Vec<_> = ids
                    .iter()
                    .flat_map(|from| ids.iter().map(move |to| (from, to)))
                    .filter(|(from, to)| self.game.check_connection(from, to).is_ok())
                    .collect();
                if !allowed.is_empty() {
                    let (from, to) = index.get(&allowed);
                    self.connect(from, to)?;
                }
            }
            Op::Remove(index) => {
                let lines = self.game.lines();
                if !lines.is_empty() {
                    let line = index.get(lines).id;
                    let removed = self.operate(Phase::Playing, |game| game.remove(line))?;
                    if removed == Some(Removal::Draining) {
                        count(&self.seen.drained);
                    }
                }
            }
            Op::Choose(upgrade) => {
                let chosen = self.operate(Phase::Upgrade, |game| game.choose_upgrade(*upgrade))?;
                if chosen.is_some() {
                    self.granted += self.game.balance.weekly_conveyor_stock;
                    if *upgrade == Upgrade::ConveyorStock {
                        self.granted += self.game.balance.upgrade_conveyor_stock;
                    }
                }
            }
            Op::Challenge => {
                if self.operate(Phase::Clear, Game::start_challenge)?.is_some() {
                    count(&self.seen.challenged);
                }
            }
        }
        self.check()?;
        self.check_items()
    }

    fn step(&mut self) -> TestCaseResult {
        let (phase, nodes) = (self.game.phase(), self.game.nodes().len());
        let upcoming = self.game.upcoming().copied();
        let stopped = (phase != Phase::Playing).then(|| self.game.clone());
        self.game.step();
        if let Some(before) = stopped {
            prop_assert!(self.game == before, "7: 止まっている間に状態が変わった");
        }
        if let Some(node) = self.game.nodes().get(nodes) {
            count(&self.seen.spawned);
            let (kind, x, y) = (node.kind, node.x, node.y);
            prop_assert_eq!(
                upcoming,
                Some(Upcoming { kind, x, y }),
                "8: 予告と違うノードが出た"
            );
        }
        if self.game.phase() != phase {
            count(match self.game.phase() {
                Phase::Upgrade => &self.seen.weekend,
                Phase::Clear => &self.seen.clear,
                _ => &self.seen.game_over,
            });
        }
        self.check()
    }

    fn connect(&mut self, from: &NodeId, to: &NodeId) -> TestCaseResult {
        let cancels = self.game.check_connection(from, to) == Ok(0);
        let connected = self.operate(Phase::Playing, |game| game.connect(from, to))?;
        prop_assert!(!cancels || connected.is_some(), "確かめた結果と違う");
        if cancels {
            count(&self.seen.cancelled);
        }
        Ok(())
    }

    /// `phase` のときだけ受け付け、拒否したら状態が変わらない操作をする。
    fn operate<T>(
        &mut self,
        phase: Phase,
        operation: impl FnOnce(&mut Game) -> Result<T, GameError>,
    ) -> Result<Option<T>, TestCaseError> {
        let before = self.game.clone();
        let result = operation(&mut self.game);
        if before.phase() != phase {
            prop_assert!(result.is_err(), "7: {:?} で受け付けた", before.phase());
        }
        if result.is_err() {
            prop_assert!(self.game == before, "7: 拒否したのに状態が変わった");
        }
        Ok(result.ok())
    }

    /// 1刻みごとに確かめる条件。
    fn check(&self) -> TestCaseResult {
        let game = &self.game;
        prop_assert!(
            !game.is_challenging() || game.phase() != Phase::Clear,
            "9: 限界に挑戦の間にクリアになった"
        );
        let stored: usize = game.nodes().iter().map(Node::stored).sum();
        prop_assert_eq!(
            game.next_item_id - 1,
            (game.shipped_count() as usize + stored + in_transit(game)) as u64,
            "1: 仕入れた数 = 出荷数 + 保管中 + 搬送中"
        );

        let laid: u32 = game.lines().iter().map(|line| line.cost).sum();
        prop_assert_eq!(
            game.conveyor_stock() + laid,
            self.granted,
            "2: 残量 + 敷設中 = 渡された合計"
        );
        prop_assert!(
            game.lines().len() <= game.max_connections() as usize,
            "3: 接続数の上限を超えた"
        );
        if game.lines().len() == game.max_connections() as usize {
            count(&self.seen.limited);
        }

        for node in game.nodes() {
            let coming: usize = game
                .lines()
                .iter()
                .filter(|line| line.to == node.id)
                .map(|line| line.items.len())
                .sum();
            prop_assert!(
                node.stored() + coming <= node.max_cap as usize,
                "4: {} が上限を超える",
                node.id
            );
            if node.is_full() {
                count(&self.seen.full);
            }
        }
        Ok(())
    }

    /// 操作ごとに確かめる条件。
    fn check_items(&self) -> TestCaseResult {
        let game = &self.game;
        let mut sections = HashSet::new();
        for line in game.lines() {
            let (from, to) = (game.node(&line.from).unwrap(), game.node(&line.to).unwrap());
            prop_assert_eq!(
                game.difficulty.next(from.kind),
                Some(to.kind),
                "5: 許可されない接続"
            );
            prop_assert!(sections.insert((&line.from, &line.to)), "5: 重複した接続");
        }

        let stored = game
            .nodes()
            .iter()
            .flat_map(|n| n.input.iter().chain(&n.output));
        let moving = game
            .lines()
            .iter()
            .flat_map(|l| l.items.iter().map(|m| &m.item));
        let mut ids = HashSet::new();
        for item in stored.chain(moving) {
            prop_assert!(ids.insert(item.id), "1: 同じ物資が2つある");
        }
        Ok(())
    }
}

fn runner() -> TestRunner {
    let mut config = ProptestConfig::default();
    if config.rng_seed == RngSeed::Random {
        config.rng_seed = RngSeed::Fixed(1);
    }
    // シードを固定しているので、失敗した例をファイルに残さなくても再現できる
    config.failure_persistence = None;
    TestRunner::new(config)
}

fn play<'a>(case: &Case, seen: &'a Seen) -> Result<Play<'a>, TestCaseError> {
    let mut play = Play::start(case, seen);
    play.check()?;
    for op in &case.ops {
        play.apply(op)?;
    }
    Ok(play)
}

#[test]
fn 不変条件_どんな操作列でも守る() {
    let seen = Seen::default();
    let result = runner().run(&case(), |case| play(&case, &seen).map(|_| ()));
    if let Err(error) = result {
        panic!("{error}");
    }
    // 確かめたい場面が、実際に何度も起きていること
    for (name, cell) in [
        ("週末", &seen.weekend),
        ("クリア", &seen.clear),
        ("ゲームオーバー", &seen.game_over),
        ("流れ切るまで待つ撤去", &seen.drained),
        ("撤去の取り消し", &seen.cancelled),
        ("出現", &seen.spawned),
        ("限界に挑戦", &seen.challenged),
        ("満杯", &seen.full),
        ("接続数の上限", &seen.limited),
    ] {
        assert!(cell.get() >= 10, "{name}が少ない: {seen:?}");
    }
}

#[test]
fn 不変条件_同じシードと操作列なら同じ結果になる() {
    let seen = Seen::default();
    let result = runner().run(&case(), |case| {
        let (first, second) = (play(&case, &seen)?, play(&case, &seen)?);
        prop_assert!(first.game == second.game, "6: 結果が違う");
        Ok(())
    });
    if let Err(error) = result {
        panic!("{error}");
    }
}
