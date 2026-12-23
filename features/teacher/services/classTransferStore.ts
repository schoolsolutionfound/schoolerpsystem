import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cancelTransferApi,
  createTransferApi,
  fetchTransferCandidatesApi,
  fetchTransfersApi,
  respondToTransferApi,
  type ClassTransferDto,
  type TransferCandidateDto,
} from '../../../api/campus';
import { useUserStore } from '../../../store/useUserStore';

export type ClassTransferRequest = ClassTransferDto;
export type TeacherDirectoryItem = TransferCandidateDto;

const TEACHING_ROLES = ['teacher', 'hod', 'principal'];
const NO_REQUESTS: ClassTransferRequest[] = [];

export const isRequestForTeacher = (request: ClassTransferRequest): boolean => request.direction === 'incoming';
export const isRequestFromTeacher = (request: ClassTransferRequest): boolean => request.direction === 'outgoing';

/**
 * Class cover requests sent to and by the signed-in teacher. Backed by the
 * server, so both teachers see the same request and its current status.
 */
export function useClassTransfers() {
  const queryClient = useQueryClient();
  const email = useUserStore((s) => s.email);
  const userRole = useUserStore((s) => s.userRole);
  const queryKey = ['class-transfers', email];

  const { data, refetch } = useQuery({
    queryKey,
    queryFn: fetchTransfersApi,
    enabled: Boolean(email) && TEACHING_ROLES.includes(userRole),
  });
  const requests = data ?? NO_REQUESTS;

  // Refresh on failure too: it usually means the other teacher acted first.
  const onSettled = () => queryClient.invalidateQueries({ queryKey });

  const { mutateAsync: sendTransferRequest } = useMutation({ mutationFn: createTransferApi, onSettled });
  const { mutateAsync: respond } = useMutation({
    mutationFn: (v: { id: string; status: 'accepted' | 'rejected' }) => respondToTransferApi(v.id, v.status),
    onSettled,
  });
  const { mutateAsync: cancelTransferRequest } = useMutation({ mutationFn: cancelTransferApi, onSettled });

  const respondToRequest = useCallback(
    (id: string, status: 'accepted' | 'rejected') => respond({ id, status }),
    [respond]
  );

  /** The open request this teacher sent for a class on a date, if any. */
  const getTransferForPeriod = useCallback(
    (slotId: string, date: string) =>
      requests.find(
        (r) => r.direction === 'outgoing' && r.periodId === slotId && r.date === date && r.status !== 'rejected'
      ),
    [requests]
  );

  return { requests, refetch, sendTransferRequest, respondToRequest, cancelTransferRequest, getTransferForPeriod };
}

/** Teachers who are free to cover the given class on the date. */
export function useTransferCandidates(slotId: string | undefined, date: string | undefined) {
  return useQuery({
    queryKey: ['class-transfer-candidates', slotId, date],
    queryFn: () => fetchTransferCandidatesApi(slotId!, date!),
    enabled: Boolean(slotId && date),
  });
}
