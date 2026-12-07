import { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";
import { DealerNotFoundError } from "./dealerProfitService";

/**
 * Pure read of a dealer's inventory snapshot for the AI assistant
 * `get_inventory_snapshot` tool. Returns the product list (top 40 by
 * urgency) plus summary counts and the total inventory value.
 *
 * The existing HTTP endpoint (`dealerProductController.getInventorySummary`)
 * keeps its own inline computation — this service is tool-side only to
 * avoid any risk of drift against the live frontend.
 */

export interface InventorySnapshotProduct {
  id: string;
  name: string;
  type: string;
  unit: string;
  currentStock: number;
  lowStockThreshold: number | null;
  costValue: number;
}

export interface InventorySnapshot {
  totalProducts: number;
  lowStockCount: number;
  outOfStockCount: number;
  productsByType: Array<{ type: string; _count: number }>;
  totalInventoryValue: number;
  /** Top 40, sorted: out-of-stock → low-stock → in-stock, then by name. */
  products: InventorySnapshotProduct[];
  /** totalProducts - products.length */
  omittedCount: number;
}

const PRODUCT_LIMIT = 40;

export async function getInventorySnapshot(userId: string): Promise<InventorySnapshot> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const baseWhere: Prisma.DealerProductWhereInput = { dealerId: dealer.id };

  const [totalProducts, outOfStockCount, productsByType, allProducts] = await Promise.all([
    prisma.dealerProduct.count({ where: baseWhere }),
    prisma.dealerProduct.count({
      where: { ...baseWhere, currentStock: { lte: 0 } },
    }),
    prisma.dealerProduct.groupBy({
      by: ["type"],
      where: baseWhere,
      _count: true,
    }),
    prisma.dealerProduct.findMany({
      where: baseWhere,
      select: {
        id: true,
        name: true,
        type: true,
        unit: true,
        currentStock: true,
        minStock: true,
        costPrice: true,
      },
    }),
  ]);

  // Low-stock count: currentStock <= minStock when minStock is set.
  const lowStockCount = allProducts.filter(
    (p) => p.minStock != null && Number(p.currentStock) <= Number(p.minStock),
  ).length;

  const totalInventoryValue = allProducts.reduce(
    (sum, p) => sum + Number(p.currentStock) * Number(p.costPrice),
    0,
  );

  // Sort: out-of-stock first, then low-stock, then the rest; alphabetical within.
  const bucket = (p: (typeof allProducts)[number]) => {
    if (Number(p.currentStock) <= 0) return 0;
    if (p.minStock != null && Number(p.currentStock) <= Number(p.minStock)) return 1;
    return 2;
  };
  const sorted = [...allProducts].sort((a, b) => {
    const ba = bucket(a);
    const bb = bucket(b);
    if (ba !== bb) return ba - bb;
    return a.name.localeCompare(b.name);
  });

  const products: InventorySnapshotProduct[] = sorted
    .slice(0, PRODUCT_LIMIT)
    .map((p) => ({
      id: p.id,
      name: p.name,
      type: p.type,
      unit: p.unit,
      currentStock: Number(p.currentStock),
      lowStockThreshold: p.minStock != null ? Number(p.minStock) : null,
      costValue: Number(p.currentStock) * Number(p.costPrice),
    }));

  return {
    totalProducts,
    lowStockCount,
    outOfStockCount,
    productsByType: productsByType.map((row) => ({ type: row.type, _count: row._count })),
    totalInventoryValue,
    products,
    omittedCount: totalProducts - products.length,
  };
}
