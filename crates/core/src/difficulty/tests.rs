use super::Difficulty::{self, Easy, Hard};
use crate::config::GameConfig;
use crate::node::NodeKind::{self, Assembly, Packing, Process, Shipping, Supply};

/// 仕入れから順に進める工程。
fn path(difficulty: Difficulty) -> Vec<NodeKind> {
    std::iter::successors(Some(Supply), |&kind| difficulty.next(kind)).collect()
}

#[test]
fn 易は仕入れ_生産_梱包_出荷の順に進む() {
    assert_eq!(path(Easy), [Supply, Process, Packing, Shipping]);
}

#[test]
fn 難は生産と梱包の間に_組立が入る() {
    assert_eq!(path(Hard), [Supply, Process, Assembly, Packing, Shipping]);
}

#[test]
fn 出荷と_通らない工程には_次がない() {
    assert_eq!(Easy.next(Shipping), None);
    assert_eq!(Hard.next(Shipping), None);
    assert_eq!(Easy.next(Assembly), None);
}

#[test]
fn 工程の並びは_進む順と同じ() {
    for difficulty in Difficulty::ALL {
        assert_eq!(difficulty.flow(), path(difficulty));
    }
}

#[test]
fn どの難易度の設定も読み込め_ステージのidは重ならない() {
    let mut ids = Vec::new();
    for difficulty in Difficulty::ALL {
        let config = GameConfig::embedded(difficulty).unwrap();
        assert_eq!(config.difficulty, difficulty);
        ids.extend(config.stages.into_iter().map(|stage| stage.id.0));
    }
    // 今までの記録は、易のものとして残る
    assert_eq!(ids[..3], ["stage-1", "stage-2", "stage-3"]);
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), 6);
}
