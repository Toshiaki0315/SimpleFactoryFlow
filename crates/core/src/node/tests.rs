use super::{NodeKind, PerKind};

#[test]
fn 種類ごとの値を取り違えずに取り出す() {
    let mut values = PerKind {
        supply: 1,
        process: 2,
        assembly: 3,
        packing: 4,
        shipping: 5,
    };
    assert_eq!(NodeKind::ALL.map(|kind| *values.get(kind)), [1, 2, 3, 4, 5]);
    for kind in NodeKind::ALL {
        *values.get_mut(kind) *= 10;
    }
    assert_eq!(
        NodeKind::ALL.map(|kind| *values.get(kind)),
        [10, 20, 30, 40, 50]
    );
}
