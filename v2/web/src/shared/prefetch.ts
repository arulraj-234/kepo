import type { QueryClient } from '@tanstack/react-query';
import { apiRequest } from './api';
import type { AlbumDetail, ArtistDetail, PlaylistDetail } from './types';

export function prefetchArtist(qc: QueryClient, id?: string) {
  if (!id) return;
  void qc.prefetchQuery({
    queryKey: ['artist', id],
    queryFn: () => apiRequest<ArtistDetail>(`/v2/catalog/artists/${id}`),
    staleTime: 1000 * 60 * 10,
  });
}

export function prefetchAlbum(qc: QueryClient, id?: string) {
  if (!id) return;
  void qc.prefetchQuery({
    queryKey: ['album', id],
    queryFn: () => apiRequest<AlbumDetail>(`/v2/catalog/albums/${id}`),
    staleTime: 1000 * 60 * 10,
  });
}

export function prefetchPlaylist(qc: QueryClient, id?: string, isLocal = false) {
  if (!id) return;
  const endpoint = isLocal ? `/v2/library/playlists/${id}` : `/v2/catalog/playlists/${id}`;
  void qc.prefetchQuery({
    queryKey: ['playlist', isLocal ? 'local' : 'catalog', id],
    queryFn: () => apiRequest<PlaylistDetail>(endpoint),
    staleTime: 1000 * 60 * 10,
  });
}
