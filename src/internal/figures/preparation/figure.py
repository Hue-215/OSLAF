# Fixed figure that prepares the font cache for matplotlib figures (docs/content-schema.md, "Isolation of the conversion").
# It contains Japanese text and math to build the font list that subject figures use
import matplotlib.pyplot as plt

plt.plot([0, 1], [0, 1], label="$x^2$")
plt.xlabel("時間")
plt.legend()
