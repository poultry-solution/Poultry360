import type { Metadata } from "next";
import EmptyMarketingPageShell from "@/components/landing/EmptyMarketingPageShell";
import PricingPlans from "@/components/landing/PricingPlans";

export const metadata: Metadata = {
  title: "Pricing | Poultry360",
  description:
    "Poultry360 yearly prices for broiler farms, layer farms, hatcheries and feed dealers in Nepal. Pay by farm size. Prices include 13% VAT.",
  alternates: {
    canonical: "/pricing",
  },
};

export default function PricingPage() {
  return (
    <EmptyMarketingPageShell>
      <PricingPlans />
    </EmptyMarketingPageShell>
  );
}
