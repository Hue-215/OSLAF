#import "@preview/lilaq:0.6.0" as lq
#lq.diagram(
  width: 4cm,
  height: 3cm,
  xaxis: (ticks: (-2, 0, 1)),
  yaxis: (ticks: (0, 1, 2, 3, 4)),
  lq.plot(lq.linspace(-2, 1.5, num: 50), x => calc.exp(x), mark: none, color: black),
)
