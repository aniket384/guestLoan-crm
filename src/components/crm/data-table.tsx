"use client";
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { T, TableWrap, Td, Th, Tr } from "@/components/ui/table";
import { Empty, TableSkeleton } from "@/components/ui/states";

/** TanStack-powered table on md+, stacked cards on small screens (no horizontal page scroll). */
export function DataTable<R>({ data, columns, loading, emptyTitle = "No records found", emptyHint, card, onRowClick }: {
  data: R[]; columns: ColumnDef<R, unknown>[]; loading?: boolean; emptyTitle?: string; emptyHint?: string;
  card: (row: R) => React.ReactNode; onRowClick?: (row: R) => void;
}) {
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() });
  if (loading && !data.length) return <TableSkeleton />;
  if (!data.length) return <Empty title={emptyTitle} hint={emptyHint} />;
  return (
    <>
      <div className="hidden md:block">
        <TableWrap>
          <T>
            <thead>{table.getHeaderGroups().map((g) => <tr key={g.id}>{g.headers.map((h) => <Th key={h.id}>{flexRender(h.column.columnDef.header, h.getContext())}</Th>)}</tr>)}</thead>
            <tbody>
              {table.getRowModel().rows.map((r) => (
                <Tr key={r.id} className={onRowClick ? "cursor-pointer" : ""} onClick={onRowClick ? () => onRowClick(r.original) : undefined}>
                  {r.getVisibleCells().map((c) => <Td key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</Td>)}
                </Tr>
              ))}
            </tbody>
          </T>
        </TableWrap>
      </div>
      <ul className="divide-y divide-slate-100 md:hidden">{data.map((r, i) => <li key={i} className="px-4 py-3">{card(r)}</li>)}</ul>
    </>
  );
}
