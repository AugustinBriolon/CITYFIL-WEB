import type { StreetReportStatus, StreetReportView } from "@/lib/streets/street-report";
import type { NewStreetReportRow, StreetReportRepository } from "@/server/repositories/street-report-repository";
import type { TileBox } from "@/server/repositories/area-repository";

type FakeWay = { areaId: number; osmWayId: number; name: string | null; lng: number; lat: number };
type Row = NewStreetReportRow & { id: string; status: StreetReportStatus; createdAt: Date };

const WAY_BOX: TileBox = { west: 0, south: 0, east: 1, north: 1 };

/**
 * Mirrors the Postgres repository without geometry: a way is "near" a point only at its exact coordinates,
 * and a restored street always reports the same box.
 */
export function createInMemoryStreetReportRepository(ways: FakeWay[] = []) {
  const rows: Row[] = [];
  const sameWay = (row: Row, way: { areaId: number; osmWayId: number }) =>
    row.areaId === way.areaId && row.osmWayId === way.osmWayId;
  const toView = (row: Row): StreetReportView => ({ id: row.id, status: row.status, name: row.streetName, paths: [] });

  const reports: StreetReportRepository = {
    async findNearestWay(areaId, point) {
      const way = ways.find((w) => w.areaId === areaId && w.lng === point.lng && w.lat === point.lat);
      return way && { osmWayId: way.osmWayId, name: way.name };
    },
    async isAlreadyReported(userId, way) {
      return rows.some((row) => sameWay(row, way) && (row.userId === userId || row.status === "approved"));
    },
    async countPending(userId) {
      return rows.filter((row) => row.userId === userId && row.status === "pending").length;
    },
    async create(report, maxPending) {
      if (rows.some((row) => sameWay(row, report) && row.userId === report.userId)) return null;
      if (rows.filter((row) => row.userId === report.userId && row.status === "pending").length >= maxPending) {
        return null;
      }
      const row: Row = { ...report, id: `report-${rows.length + 1}`, status: "pending", createdAt: new Date() };
      rows.push(row);
      return toView(row);
    },
    async listForMap(userId, areaId) {
      return rows
        .filter((row) => row.areaId === areaId)
        .filter((row) => row.status === "approved" || (row.status === "pending" && row.userId === userId))
        .map(toView);
    },
    async listPending() {
      return rows
        .filter((row) => row.status === "pending")
        .map((row) => ({
          id: row.id,
          cityName: null,
          streetName: row.streetName,
          comment: row.comment,
          reporterId: row.userId,
          reporterName: row.userId,
          osmWayId: row.osmWayId,
          createdAt: row.createdAt,
          lat: row.lat,
          lng: row.lng,
        }));
    },
    async review(reportId, status) {
      const row = rows.find((candidate) => candidate.id === reportId);
      if (!row) return null;
      const approvedBefore = rows.some((other) => sameWay(other, row) && other.status === "approved");
      row.status = status;
      const approvedAfter = rows.some((other) => sameWay(other, row) && other.status === "approved");
      return { areaId: row.areaId, restoredBox: approvedBefore && !approvedAfter ? WAY_BOX : null };
    },
  };

  return { reports, rows };
}
