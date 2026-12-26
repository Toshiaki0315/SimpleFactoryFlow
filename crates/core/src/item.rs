//! ラインを流れる物資。

/// 物資の種類。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ItemKind {
    /// 原材料。
    Raw,
    /// 加工品。
    Processed,
    /// 箱。
    Packed,
}

/// 物資の ID。加工されて種類が変わっても同じ ID のまま流れる。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ItemId(pub u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Item {
    pub id: ItemId,
    pub kind: ItemKind,
}

/// 搬送中の物資。
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct InTransit {
    pub item: Item,
    /// 送り元を 0、送り先を 1 とした位置。
    pub progress: f64,
}
