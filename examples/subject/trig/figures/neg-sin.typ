#import "@preview/lilaq:0.6.0" as lq
#lq.diagram(
  width: 6cm,
  height: 3.5cm,
  xlabel: [$theta$（°）],
  xaxis: (ticks: (0, 30, 60, 90)),
  ylim: (-1.1, 1.1),
  lq.plot(lq.linspace(0, 90, num: 91), x => -calc.sin(x * 1deg), mark: none, color: black),
)
