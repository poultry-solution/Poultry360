import { ApiHelper } from "../helpers/api.helper";
import prisma from "../../src/utils/prisma";

/**
 * Combined egg stock (GET /egg-inventory?scope=all): adds up every layer
 * batch of the owner, splits it by batch (only batches with eggs), follows
 * sales right away, and never counts another farmer's batches.
 */
async function cleanupUser(userId: string) {
  await prisma.farm.deleteMany({ where: { ownerId: userId } });
  await prisma.inventoryUsage.deleteMany({ where: { item: { userId } } });
  await prisma.inventoryTransaction.deleteMany({ where: { item: { userId } } });
  await prisma.businessAuditLog.deleteMany({ where: { OR: [{ accountOwnerId: userId }, { actorId: userId }] } });
  await prisma.user.deleteMany({ where: { id: userId } });
}

const day = (n: number) => `2026-10-${String(n).padStart(2, "0")}T00:00:00.000Z`;

async function setUpFarmer(api: ApiHelper, label: string) {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 10_000)}`.slice(-10);
  const registration = await api.post("/auth/register", {
    name: `Egg All ${label} ${suffix}`,
    phone: `+97792${suffix}`,
    password: "Farmer-egg-all-123",
    role: "OWNER",
  });
  expect(registration.status).toBe(201);
  api.setAuthToken(registration.body.accessToken);
  expect((await api.post("/test/approve-current-user")).status).toBe(200);

  const farmId = (await api.post("/farms", { name: `Egg Farm ${suffix}`, capacity: 100 })).body.data.id;
  const hens = await api.post("/inventory", {
    name: `Pullets ${suffix}`,
    currentStock: 60,
    unit: "bird",
    itemType: "CHICKS",
    rate: 650,
  });
  expect(hens.status).toBe(201);

  const newBatch = async (name: string) => {
    const batch = await api.post("/batches", {
      batchNumber: `${name}-${suffix}`,
      startDate: day(1),
      batchType: "LAYERS",
      farmId,
      chicksInventory: [{ itemId: hens.body.data.id, quantity: 20 }],
    });
    expect(batch.status).toBe(201);
    return batch.body.data.id as string;
  };

  return { userId: registration.body.user.id as string, farmId, suffix, newBatch };
}

describe("Farmer combined egg inventory API", () => {
  const apiA = new ApiHelper();
  const apiB = new ApiHelper();
  let userA: string;
  let userB: string;
  let farmA: string;
  let batch1: string;
  let batch2: string;
  let largeId: string;
  let smallId: string;

  beforeAll(async () => {
    const a = await setUpFarmer(apiA, "A");
    userA = a.userId;
    farmA = a.farmId;
    batch1 = await a.newBatch("ONE");
    batch2 = await a.newBatch("TWO");
    await a.newBatch("EMPTY");

    largeId = (await apiA.post("/egg-types", { name: "Large", code: `L${a.suffix.slice(-6)}` })).body.data.id;
    smallId = (await apiA.post("/egg-types", { name: "Small", code: `S${a.suffix.slice(-6)}` })).body.data.id;

    expect(
      (await apiA.post(`/batches/${batch1}/egg-production`, {
        date: day(10),
        countByType: { [largeId]: 100, [smallId]: 30 },
      })).status
    ).toBe(201);
    expect(
      (await apiA.post(`/batches/${batch2}/egg-production`, { date: day(10), countByType: { [largeId]: 50 } })).status
    ).toBe(201);

    // Farmer B has eggs too; they must never show up in A's total.
    const b = await setUpFarmer(apiB, "B");
    userB = b.userId;
    const bBatch = await b.newBatch("B");
    const bLarge = (await apiB.post("/egg-types", { name: "Large", code: `L${b.suffix.slice(-6)}` })).body.data.id;
    expect(
      (await apiB.post(`/batches/${bBatch}/egg-production`, { date: day(10), countByType: { [bLarge]: 999 } })).status
    ).toBe(201);
  });

  afterAll(async () => {
    if (userA) await cleanupUser(userA);
    if (userB) await cleanupUser(userB);
  });

  it("adds up all batches and splits by batch, leaving out empty batches and other farmers", async () => {
    const res = await apiA.get("/egg-inventory?scope=all");
    expect(res.status).toBe(200);
    expect(res.body.data.quantities[largeId]).toBe(150);
    expect(res.body.data.quantities[smallId]).toBe(30);
    expect(Object.keys(res.body.data.quantities).sort()).toEqual([largeId, smallId].sort());

    const split = res.body.data.batches as Array<{ batchId: string; total: number; quantities: Record<string, number> }>;
    expect(split.map((b) => b.batchId).sort()).toEqual([batch1, batch2].sort());
    expect(split.find((b) => b.batchId === batch1)).toMatchObject({ total: 130, quantities: { [largeId]: 100, [smallId]: 30 } });
    expect(split.find((b) => b.batchId === batch2)).toMatchObject({ total: 50 });

    // One batch and the old no-batch call keep working as before.
    expect((await apiA.get(`/egg-inventory?batchId=${batch2}`)).body.data.quantities[largeId]).toBe(50);
    expect((await apiA.get("/egg-inventory")).body.data.quantities[largeId]).toBe(0);
  });

  it("goes down as soon as eggs are sold from a batch", async () => {
    const sale = await apiA.post("/sales", {
      date: day(12),
      amount: 1,
      quantity: 1,
      unitPrice: 1,
      itemType: "EGGS",
      farmId: farmA,
      batchId: batch2,
      eggLineItems: [{ eggTypeId: largeId, quantity: 20, unitPrice: 15 }],
    });
    expect(sale.status).toBe(201);

    const res = await apiA.get("/egg-inventory?scope=all");
    expect(res.body.data.quantities[largeId]).toBe(130);
    expect(res.body.data.batches.find((b: { batchId: string }) => b.batchId === batch2).total).toBe(30);
  });
});
