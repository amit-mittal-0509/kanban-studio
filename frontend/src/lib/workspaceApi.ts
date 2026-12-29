import type { Profile } from "@/lib/authApi";
import { request } from "@/lib/http";

// Viewers read; members also edit boards and comment; admins also manage members and boards.
export type Role = "admin" | "member" | "viewer";
export type Organization = { id: string; name: string; role: Role };
export type Member = Profile & { role: Role };
export type BoardSummary = { id: string; name: string };
export type Comment = {
  id: number;
  cardId: string;
  body: string;
  createdAt: string;
  author: { userId: string; name: string; avatarUrl: string | null };
};

export const canEdit = (role: Role) => role !== "viewer";
export const isAdmin = (role: Role) => role === "admin";

export const fetchOrganizations = async () =>
  (await request<{ organizations: Organization[] }>("/api/orgs")).organizations;

export const createOrganization = (name: string) =>
  request<Organization>("/api/orgs", { method: "POST", body: { name } });

export const renameOrganization = (organizationId: string, name: string) =>
  request<void>(`/api/orgs/${organizationId}`, { method: "PATCH", body: { name } });

export const fetchMembers = async (organizationId: string) =>
  (await request<{ members: Member[] }>(`/api/orgs/${organizationId}/members`)).members;

export const addMember = (organizationId: string, identifier: string, role: Role) =>
  request<Member>(`/api/orgs/${organizationId}/members`, { method: "POST", body: { identifier, role } });

export const changeRole = (organizationId: string, userId: string, role: Role) =>
  request<void>(`/api/orgs/${organizationId}/members/${userId}`, { method: "PATCH", body: { role } });

export const removeMember = (organizationId: string, userId: string) =>
  request<void>(`/api/orgs/${organizationId}/members/${userId}`, { method: "DELETE" });

export const fetchBoards = async (organizationId: string) =>
  (await request<{ boards: BoardSummary[] }>(`/api/orgs/${organizationId}/boards`)).boards;

export const createBoard = (organizationId: string, name: string) =>
  request<BoardSummary>(`/api/orgs/${organizationId}/boards`, { method: "POST", body: { name } });

export const renameBoard = (boardId: string, name: string) =>
  request<void>(`/api/boards/${boardId}`, { method: "PATCH", body: { name } });

export const archiveBoard = (boardId: string) => request<void>(`/api/boards/${boardId}`, { method: "DELETE" });

export const fetchComments = async (boardId: string, cardId: string) =>
  (await request<{ comments: Comment[] }>(`/api/boards/${boardId}/cards/${cardId}/comments`)).comments;

export const addComment = (boardId: string, cardId: string, body: string) =>
  request<Comment>(`/api/boards/${boardId}/cards/${cardId}/comments`, { method: "POST", body: { body } });

export const deleteComment = (boardId: string, commentId: number) =>
  request<void>(`/api/boards/${boardId}/comments/${commentId}`, { method: "DELETE" });
