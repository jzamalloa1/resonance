import type { Metadata } from "next";
import { PageFrame } from "@/components/page/page-frame";
import { Styleboard } from "@/components/styleboard/styleboard";

export const metadata: Metadata = { title: "Style board" };

/** Midnight Aurora, on one page: tokens, palette, ramps, type and components, in the live theme. */
export default function StyleboardPage() {
  return (
    <PageFrame
      wide
      title="Midnight Aurora"
      description="Resonance's design system on one page. Everything here renders from the same tokens the app uses; flip the theme to see light mode."
    >
      <Styleboard />
    </PageFrame>
  );
}
