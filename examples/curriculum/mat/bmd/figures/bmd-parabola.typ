#import "@preview/lilaq:0.6.0" as lq
#let xs = lq.linspace(0, 1, num: 50)
#let m(x) = calc.pow(1 - x, 2)
#lq.diagram(
  width: 6cm,
  height: 3.5cm,
  xaxis: (ticks: ((0, [固定端]), (1, [自由端]))),
  yaxis: (ticks: none),
  ylim: (0, 1.1),
  lq.fill-between(xs, m, fill: black.transparentize(85%)),
  lq.plot(xs, m, mark: none, color: black),
)
