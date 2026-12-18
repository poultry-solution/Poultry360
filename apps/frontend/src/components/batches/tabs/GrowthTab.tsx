import React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { useIsViewOnly } from "@/common/store/store";
import { Badge } from "@/common/components/ui/badge";
import { Plus, Loader2, Trash2 } from "lucide-react";
import { DateDisplay } from "@/common/components/ui/date-display";
import type { WeightRecord } from "@/fetchers/weight/weightQueries";

interface GrowthTabProps {
  isBatchClosed: boolean;
  weightsLoading: boolean;
  weightsError: any;
  weights: WeightRecord[];
  setIsWeightModalOpen: (open: boolean) => void;
  onDeleteWeight: (weight: WeightRecord) => void;
  isDeletingWeight: boolean;
}

export function GrowthTab({
  isBatchClosed,
  weightsLoading,
  weightsError,
  weights,
  setIsWeightModalOpen,
  onDeleteWeight,
  isDeletingWeight,
}: GrowthTabProps) {
  const isViewOnly = useIsViewOnly();
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle>Growth (Weights)</CardTitle>
          <CardDescription className="hidden sm:block">
            Track average bird weight over time
          </CardDescription>
        </div>
        <div className="shrink-0 w-full sm:w-auto">
          {!isBatchClosed && (
            <WriteButton
              className="bg-primary hover:bg-primary/90 w-full sm:w-auto"
              onClick={() => setIsWeightModalOpen(true)}
            >
              <Plus className="h-4 w-4 mr-2" />
              Record Weight
            </WriteButton>
          )}
          {isBatchClosed && (
            <Badge variant="secondary" className="bg-gray-100 text-gray-600 w-full sm:w-auto justify-center">
              Batch Closed - No New Entries
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {weightsLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span className="ml-2">Loading weights...</span>
          </div>
        ) : weightsError ? (
          <div className="text-center py-8">
            <p className="text-red-600">Failed to load weights.</p>
          </div>
        ) : weights.length === 0 ? (
          <div className="text-center py-8 text-gray-500">
            <p>No weight records yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {(() => {
              const weightsAsc = [...weights].sort(
                (a: any, b: any) =>
                  new Date(a.date).getTime() - new Date(b.date).getTime()
              );
              return (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/50 border-y">
                      <th className="text-left px-4 py-2">Date</th>
                      <th className="text-right px-4 py-2">
                        Avg Weight (kg)
                      </th>
                      <th className="text-right px-4 py-2">Sample Size</th>
                      <th className="text-left px-4 py-2">Source</th>
                      <th className="text-left px-4 py-2">Notes</th>
                      <th className="text-right px-4 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {weightsAsc.map((w: any) => (
                      <tr key={w.id} className="hover:bg-muted/30">
                        <td className="px-4 py-2">
                          <DateDisplay date={w.date} format="short" />
                        </td>
                        <td className="px-4 py-2 text-right">
                          {Number(w.avgWeight).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right">
                          {w.sampleCount}
                        </td>
                        <td className="px-4 py-2">
                          <Badge
                            variant="secondary"
                            className={
                              w.source === "SALE"
                                ? "bg-green-100 text-green-800"
                                : w.source === "MANUAL"
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-gray-100 text-gray-800"
                            }
                          >
                            {w.source}
                          </Badge>
                        </td>
                        <td className="px-4 py-2">{w.notes || "—"}</td>
                        <td className="px-4 py-2 text-right">
                          {!isBatchClosed && w.source === "MANUAL" ? (
                            <WriteButton
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={() => onDeleteWeight(w)}
                              disabled={isDeletingWeight}
                              aria-label={`Delete weight from ${w.date}`}
                              title={isViewOnly ? undefined : "Delete weight"}
                            >
                              {isDeletingWeight ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Trash2 className="h-4 w-4" />
                              )}
                            </WriteButton>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
