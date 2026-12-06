# imagecolorsim — Color Space Explorer & Adjuster

Open `index.html` directly in Chrome. There's no server or build step, and no internet is needed.

- **Samples:** Still life, Sky & clouds, Hue wheel + gray ramp. The images are drawn by code at startup, so they work offline. **Open image…** loads your own photo, scaled down to 360 px.
- **Click any canvas** to inspect a pixel: RGB / CMYK / HSV for the original and the result, plus chroma and hue sensitivity (60°/C per level).
- **H / S / V sliders** adjust the result in real time. **Sensor noise σ** adds seeded Gaussian noise.
- **Intermediate map:** hue-instability heatmap (5×5 circular variance), hue only, saturation, or a binary HSV color mask (hue center ± tolerance, min saturation).
- **Chart:** mean hue variance per saturation bin. It shows hue noise exploding as saturation → 0.
