#import "@preview/fletcher:0.6.0" as fletcher: diagram, edge, node
#diagram(
  node-stroke: 1pt,
  spacing: 3em,
  node((0, 0), [関数 $f(x)$]),
  edge("-|>", [微分]),
  node((1, 0), [導関数 $f'(x)$]),
)
