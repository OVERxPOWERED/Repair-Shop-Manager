# FixPro Field Log (real devices, real shops)

> The only place where real-world results are recorded. Only the owner writes here, with a date.
> Agents never tick or invent entries (see `docs/ROADMAP-v4.md` §9).
> Earlier "measured" results in `docs/decisions.md` were **not** real measurements (owner confirmed 2026-12-08).

---

## A. Stage 0 hardware checks (before any prospect demo)

### A1. IMEI scanning on your own Android phone
Phone used: ______ (model, Android version) · App build: ______ · Date: ______

Collect at least **10 real phone boxes or stickers** (yours, family's, a friendly shop's). Test each in shop lighting.

| # | Item (box / battery sticker / phone screen `*#06#`) | Barcode scan OK? (y/n, seconds) | OCR read OK? (y/n) | Check digit OK? | Notes (glare, blur, wrong digit) |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |
| 6 | | | | | |
| 7 | | | | | |
| 8 | | | | | |
| 9 | | | | | |
| 10 | | | | | |

Result: barcode __/10, OCR __/10. **Never** save a wrong IMEI: the confirm step must catch every bad read.

### A2. Bluetooth thermal printer (borrowed)
Never let a prospect's printer be the first real printer the code meets.

| Date | Printer brand / model | Paper (58 / 80 mm) | Bluetooth classic or BLE? | Paired OK? | English slip OK? | Hindi slip OK? | QR scannable? | Notes |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |
| | | | | | | | | |

Printers that pass everything go into the **supported printer list** (`docs/printers.md`). Ask every prospect for their printer model (`docs/ROADMAP-v4.md` §7.1).

### A3. End-to-end on the release build, on Cloud Run
- [ ] Google sign-in → create shop → create a job with photo → status changes → invoice → UPI QR → PDF share on WhatsApp → tracking link opens on another phone · Date: ______
- [ ] Join code: a second phone joins as staff, owner approves · Date: ______
- [ ] Backup ran and a restore was tested (`docs/runbooks/restore.md`) · Date: ______

---

## B. Founding-shop pilot log (Stage 2)

| Date | Shop | Reporter | What happened | Severity | Status / fix commit |
|---|---|---|---|---|---|
| | | | | | |

### Severity
- **Blocker:** the shop cannot work (intake fails, print fails, crash). Fix before the next customer.
- **Annoying:** works but slow or awkward. Triage in the evening.
- **Idea:** a new feature request. Add it to the "would pay for" list; do not build it during the pilot.

### Weekly questions per shop
1. What do you still do on paper?
2. What would make you pay for this?
3. Time a walk-in intake (target: under 60 seconds).
