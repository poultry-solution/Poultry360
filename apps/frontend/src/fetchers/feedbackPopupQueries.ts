import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axiosInstance from "@/common/lib/axios";

interface FeedbackPopupStatusResponse {
  success: boolean;
  data: {
    shouldShow: boolean;
    lowRatingThreshold: number;
  };
}

const keys = {
  status: ["feedback-popup", "status"] as const,
};

export function useFeedbackPopupStatus(enabled: boolean) {
  return useQuery<FeedbackPopupStatusResponse>({
    queryKey: keys.status,
    queryFn: async () => {
      const { data } = await axiosInstance.get<FeedbackPopupStatusResponse>(
        "/feedback/popup/status",
      );
      return data;
    },
    enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useSubmitFeedbackPopup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      stars: number;
      review: string;
      problems?: string;
    }) => {
      const { data } = await axiosInstance.post("/feedback/popup", body);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.status });
    },
  });
}

export function useDismissFeedbackPopup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await axiosInstance.post("/feedback/popup/dismiss");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.status });
    },
  });
}
