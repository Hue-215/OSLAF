# Fixed figure that prepares the font cache for matplotlib figures (docs/content-schema.md, "Isolation of the conversion").
# matplotlib builds the font list on import regardless of the figure; this figure checks that Japanese text and math can be drawn
import matplotlib.pyplot as plt

plt.plot([0, 1], [0, 1], label="$x^2$")
plt.xlabel("時間")
plt.legend()
