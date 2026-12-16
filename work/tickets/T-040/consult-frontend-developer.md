# Consult — frontend-developer — T-040

**Findings (client)**
- No client code claims accessories are left out, assumes a 4-garment cap, or filters by category. A grep of src/features/outfits (TryOnPanel.tsx, tryOn.ts, copy.ts, OutfitsModal) found no `accessory`/`Phụ kiện`/limit-4 logic in the render path. The only accessory logic is in suggest.ts (outfit rules, one accessory, BUG-018), which is out of scope.
- "Không hiển thị" is generic. `TRYON_COPY.notShown(names)` (copy.ts:139) is rendered by `notShown()` (TryOnPanel.tsx:57-58) at the lookup state (:136) and the result state (:223). The names come from the server's `notShown` list (tryOn.ts:65, :147, :342). Once the server stops listing accessories, the note disappears for them with no client change. Photoless items still show up there.
- Consent text (copy.ts:121): "ảnh chính của từng món trong bộ đồ được gửi tới OpenAI..." says "each item", so it is already true for accessories. It does not name a photo count or say accessories are excluded. It does name "13 tín dụng".
- That text is locked word for word to D59 (7) in work/decisions.md: copy.test.ts:94-97 asserts equality with decisions.md, and :100-103 asserts "OpenAI" and "13 tín dụng". Any change to the body needs a D-entry edit in lockstep, and D64 may not cover it.
- Other client copy is generic: `blocked.nothingToDraw` (copy.ts:143), `image.alt` (:148).
- Tests with fixtures use `notShown`: TryOnPanel.test.tsx:196-202 and copy.test.ts:113. They use "Vòng cổ" and "Túi" only as sample names, not as a rule that accessories are excluded. OutfitsModal.test.tsx:1052/1062 and tryOn.test.ts use `notShown: []`.

**Recommendations**
1. Make no client code change for the "Scope: Client" bullet. The consent text, panel and `notShown` already hold up.
2. Optionally reword the TryOnPanel.test.tsx:196-202 and copy.test.ts:113 fixtures to a photoless non-accessory name (for example "Áo sơ mi" only) so they don't suggest accessories are skipped. This is cosmetic and could count as R7 scope creep, so list it as a follow-up if unsure.
3. Leave copy.ts:121 untouched. Record "no client copy change needed" in the plan so the reviewer doesn't expect one.
4. Check the server-to-client contract: the `lookup` and `render` responses keep the same `notShown` shape, so tryOn.ts:65 needs no edit. The `RENDER_STYLE_VERSION` bump makes existing renders return `stale: true`. The client already handles that with `COPY.stale` (copy.ts:138). Check in the server tests that the stale lookup path still returns a cost.

**Risks**
- The stale banner (copy.ts:138, "phiên bản cũ của nhân vật") will show on all older renders after the bump. That is expected under OQ-22. The wording says "character version", which is slightly off, since the change is accessories, not the character.
- The user pays 13 credits for a redraw. They may be surprised that the accessory now appears. This is a low risk.

**Open questions**
- Is the consent body in D59 (7) meant to name the photo count (up to 5)? If Ming wants that, the change is a decisions.md edit plus a copy.ts edit plus the copy.test.ts assertions. I recommend no.
- Should the stale text be reworded to be neutral ("Ảnh vẽ theo phiên bản cũ")? That is a follow-up, not part of T-040.
