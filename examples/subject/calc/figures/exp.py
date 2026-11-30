import numpy as np
import matplotlib.pyplot as plt

x = np.linspace(-2, 1.5, 100)
fig, ax = plt.subplots(figsize=(2, 1.5))
ax.plot(x, np.exp(x), color='black')
ax.set_xticks([-2, 0, 1])
ax.set_yticks([0, 1, 2, 3, 4])
