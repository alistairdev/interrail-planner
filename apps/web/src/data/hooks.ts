import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDataSource } from './context';
import type { NewApiKeyInput, NewPlaceInput, NewTripInput, UpdatePlaceInput } from './types';

const queryKeys = {
  trips: ['trips'] as const,
  fullPlan: (tripId: string) => ['trips', tripId, 'plan'] as const,
  places: ['places'] as const,
  apiKeys: ['apiKeys'] as const,
  routingStatus: ['routing', 'status'] as const,
  fxRates: ['fx', 'rates'] as const,
};

export function useTrips() {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: queryKeys.trips,
    queryFn: () => dataSource.listTrips(),
  });
}

export function useFullPlan(tripId: string | null) {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: queryKeys.fullPlan(tripId ?? ''),
    queryFn: () => dataSource.getFullPlan(tripId ?? ''),
    enabled: tripId !== null,
  });
}

export function useCreateTrip() {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewTripInput) => dataSource.createTrip(input),
    onSuccess: async (trip) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.trips }),
        queryClient.invalidateQueries({ queryKey: queryKeys.fullPlan(trip.id) }),
      ]);
    },
  });
}

export function usePlaces() {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: queryKeys.places,
    queryFn: () => dataSource.listPlaces(),
  });
}

export function useCreatePlace() {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewPlaceInput) => dataSource.createPlace(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.places });
    },
  });
}

export function useUpdatePlace() {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ placeId, input }: { placeId: string; input: UpdatePlaceInput }) =>
      dataSource.updatePlace(placeId, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.places });
    },
  });
}

export function useMergePlaces() {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ keepId, mergeId }: { keepId: string; mergeId: string }) =>
      dataSource.mergePlaces(keepId, mergeId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.places });
    },
  });
}

export function useUndo() {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => dataSource.undo(),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });
}

export function useApiKeys() {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: queryKeys.apiKeys,
    queryFn: () => dataSource.listApiKeys(),
  });
}

export function useCreateApiKey() {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewApiKeyInput) => dataSource.createApiKey(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys });
    },
  });
}

export function useDisableApiKey() {
  const dataSource = useDataSource();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tokenId: string) => dataSource.disableApiKey(tokenId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys });
    },
  });
}

export function useRoutingStatus() {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: queryKeys.routingStatus,
    queryFn: () => dataSource.getRoutingStatus(),
  });
}

export function useFxRates() {
  const dataSource = useDataSource();
  return useQuery({
    queryKey: queryKeys.fxRates,
    queryFn: () => dataSource.getFxRates(),
  });
}
