# Kategna FC brand kit

Every file here is drawn by `crest.py` from the same parts: the faceted Ethiopian-wolf face, the Breakout roundel and the name ቃተኛ · KATEGNA FC. The lettering is converted to outlines (Noto Sans Ethiopic Black, Familjen Grotesk Bold), so nothing depends on fonts being installed. `png/` has a 1024 px PNG of each, and a 1500 × 500 banner.

To redraw after a change: `python crest.py <fonts dir> .` with `ethiopic.ttf` and `familjen.ttf` (both variable fonts from Google Fonts) in the fonts dir, then render the PNGs.

| File | What it is | Use it for |
| --- | --- | --- |
| `crest-colour` | The full crest: bone roundel, red rim, red faceted wolf | The default. Shirts (left chest), the site, posters |
| `crest-dark` | The same on a charcoal roundel with a bright red rim | Dark backgrounds, away kit, night-time posters |
| `crest-red` | A red roundel with a bone-white wolf | Red backgrounds and red kit |
| `crest-mono-red`, `-black`, `-white` | One colour, with the features cut out | Single-colour screen printing, embroidery, stickers, stamps; white for dark or red backgrounds |
| `icon-colour`, `-dark`, `-red` | The crest without the name | Anything small: favicons, avatars, under about 64 px |
| `icon-mono-red`, `-black`, `-white` | The icon in one colour | Small one-colour prints, watermarks |
| `head`, `head-bone` | The wolf on its own, no roundel | Patches, stickers, sleeve badges, pattern repeats |
| `wordmark-colour`, `-red`, `-black`, `-white` | ቃተኛ over KATEGNA FC | Shirt backs, banners, anywhere the name leads |
| `lockup-horizontal-colour`, `-dark`, `-white` | Crest beside the name | Site headers, letterheads, wide banners |
| `lockup-stacked-colour` | Crest above the name | Posters, the front of a shirt, the end of a video |
| `app-icon-bone`, `-red`, `-dark` | The icon on a square ground | Phone home screens, Telegram and WhatsApp group photos |
| `banner` | Crest and name on a floodlit red background, 3:1 | Telegram, WhatsApp and social profile banners |

`crest.svg`, `icon.svg` and `app-icon.svg` are the names the site uses; they're copies of `crest-colour`, `icon-colour` and `app-icon-bone`.

## Rules of thumb

- **Clear space:** keep at least the height of the wolf's ear free on every side.
- **Smallest size:** the full crest down to about 64 px (the ring lettering stops reading below that); the icon below it.
- **On photos:** use `crest-dark` or `crest-mono-white`.
- **Don't** recolour the face, stretch it, or set the name in another font: use the wordmark files.
