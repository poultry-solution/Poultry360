import { Request, Response } from "express";
import { ChickCostError, getChickCost, updateCostSettings } from "../services/hatcheryChickCostService";

const ownerOf = (req: Request) => (req as any).userId as string;

const handle = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof ChickCostError) return res.status(error.status).json({ error: error.message });
  console.error(fallback, error);
  return res.status(500).json({ error: fallback });
};

/** GET /hatchery/batches/:id/chick-cost — cost per egg and per chick for a parent batch. */
export async function getHatcheryChickCost(req: Request, res: Response) {
  try {
    const data = await getChickCost(req.params.id, ownerOf(req));
    return res.json({ data });
  } catch (error) {
    return handle(res, error, "Could not work out the chick cost");
  }
}

/** PATCH /hatchery/batches/:id/cost-settings — planned sell age and expected spent-bird value. */
export async function patchHatcheryCostSettings(req: Request, res: Response) {
  try {
    await updateCostSettings(req.params.id, ownerOf(req), req.body ?? {});
    const data = await getChickCost(req.params.id, ownerOf(req));
    return res.json({ data });
  } catch (error) {
    return handle(res, error, "Could not save the settings");
  }
}
