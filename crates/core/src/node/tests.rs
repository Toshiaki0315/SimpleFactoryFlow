use super::NodeKind;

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
