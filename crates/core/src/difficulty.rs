//! 難易度。難易度によって、物資の通る工程が変わる。

use serde::Serialize;

use crate::node::NodeKind;

/// 難易度。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Difficulty {
    /// 易。
    Easy,
    /// 難。生産のあとに、組立が入る。
    Hard,
}

impl Difficulty {
    /// 易しい順に並べた全種類。
    pub const ALL: [Self; 2] = [Self::Easy, Self::Hard];

    /// 物資の通る工程を、順に並べる。
    pub fn flow(self) -> &'static [NodeKind] {
        match self {
            Self::Easy => &[
                NodeKind::Supply,
                NodeKind::Process,
                NodeKind::Packing,
                NodeKind::Shipping,
            ],
            Self::Hard => &NodeKind::ALL,
        }
    }

    /// 次の工程を返す。最後の工程と、通らない工程なら `None`。
    pub fn next(self, kind: NodeKind) -> Option<NodeKind> {
        let mut rest = self.flow().iter().skip_while(|&&each| each != kind);
        rest.next();
        rest.next().copied()
    }
}

#[cfg(test)]
mod tests;
