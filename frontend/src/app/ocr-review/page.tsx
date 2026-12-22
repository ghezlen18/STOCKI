import React, { Suspense } from "react";
import { SplitScreenOCRReview } from "@/components/SplitScreenOCRReview";

export default function OCRReviewPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading OCR Review workspace...</div>}>
      <SplitScreenOCRReview />
    </Suspense>
  );
}
