use super::{NodeKind, PerKind};

#[test]
fn 工程は仕入れ_生産_梱包_出荷の順に進む() {
    assert_eq!(NodeKind::Supply.next(), Some(NodeKind::Process));
    assert_eq!(NodeKind::Process.next(), Some(NodeKind::Packing));
    assert_eq!(NodeKind::Packing.next(), Some(NodeKind::Shipping));
}

#[test]
fn 出荷の次の工程はない() {
    assert_eq!(NodeKind::Shipping.next(), None);
}

#[test]
fn 種類ごとの値を取り違えずに取り出す() {
    let values = PerKind {
        supply: 1,
        process: 2,
        packing: 3,
        shipping: 4,
    };
    let kinds = [
        NodeKind::Supply,
        NodeKind::Process,
        NodeKind::Packing,
        NodeKind::Shipping,
    ];
    assert_eq!(kinds.map(|kind| *values.get(kind)), [1, 2, 3, 4]);
}
