'use client';
/* طبقة تفاعلية فوق صورة شجرة جاهزة.
   الشكل النهائي بيتحدد بصور محمد (شجرة + طائر). لحد ما توصل الصور، الطبقة دي مش مفعّلة
   والمخريطة بترسم بالـSVG الحالي. لما الصور توصل: حط المسارات تحت، وبدّل TREE_ASSET_ENABLED لـtrue.
   كل الإحداثيات نسب مئوية (0-100) من صندوق الصورة عشان تشتغل على أي مقاس. */

export type Anchor = { x: number; y: number };

export const TREE_ASSET_ENABLED = false;

export const TREE_ASSETS = {
  /* صورة واحدة للشجرة كلها، أو صورتين (شجرة + طائر منفصل) */
  tree: '',            // مثال: '/tree/tree.jpg'
  bird: '',            // مثال: '/tree/bird.png' — لو فاضي بنستخدم صورة الشجرة بس
  aspect: 1.35         // عرض/ارتفاع صندوق الشجرة (نسبة بصرية)
};

/* مكان كل غصن من الخمسة (نقطة الطرف) + مكان الجذع */
export const BRANCH_ANCHORS: Anchor[] = [
  { x: 20, y: 34 },  // غصن ١ (يسار أعلى)
  { x: 38, y: 24 },  // غصن ٢
  { x: 52, y: 20 },  // غصن ٣ (وسط)
  { x: 66, y: 24 },  // غصن ٤
  { x: 82, y: 32 }   // غصن ٥ (يمين أعلى)
];

export const TRUNK_ANCHOR: Anchor = { x: 50, y: 78 };
export const CANOPY_TOP = 16;
export const GROUND_Y = 88;

/* مسار الطائر بين نقطة البداية (الجذع) وأي غصن — يستخدمه الطائر المتحرك */
export function birdPath(to: Anchor): string {
  const from = TRUNK_ANCHOR;
  const cx = (from.x + to.x) / 2;
  const cy = Math.min(from.y, to.y) - 8;
  return `M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`;
}
