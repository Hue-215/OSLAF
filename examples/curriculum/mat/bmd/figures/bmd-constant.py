import numpy as np
import matplotlib.pyplot as plt

x = np.linspace(0, 1, 100)
fig, ax = plt.subplots(figsize=(3, 1.8))
ax.fill_between(x, 0, np.full_like(x, 0.6), color='black', alpha=0.15)
ax.plot(x, np.full_like(x, 0.6), color='black')
ax.set_xticks([0, 1], ['固定端', '自由端'])
ax.set_yticks([])
ax.set_ylim(0, 1.1)
