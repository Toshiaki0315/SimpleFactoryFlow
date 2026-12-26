//! ノードの種類。

/// ノードの種類。工程の順に並べる。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NodeKind {
    Supply,
    Process,
    Packing,
    Shipping,
}

impl NodeKind {
    /// 次の工程を返す。最後の工程なら `None`。
    pub fn next(self) -> Option<Self> {
        match self {
            Self::Supply => Some(Self::Process),
            Self::Process => Some(Self::Packing),
            Self::Packing => Some(Self::Shipping),
            Self::Shipping => None,
        }
    }
}

#[cfg(test)]
mod tests;
