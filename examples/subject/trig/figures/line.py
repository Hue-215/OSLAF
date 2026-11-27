import numpy as np
import matplotlib.pyplot as plt

t = np.linspace(0, np.pi / 2, 100)
fig, ax = plt.subplots(figsize=(3, 2))
ax.plot(np.degrees(t), t / (np.pi / 2), color='black')
ax.set_xticks([0, 30, 60, 90])
ax.set_xlabel('θ（°）')
ax.set_ylim(-1.1, 1.1)
