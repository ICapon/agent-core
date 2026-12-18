import type { ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const components: Components = {
  p: (p) => <p className="my-2 first:mt-0 last:mb-0" {...omitNode(p)} />,
  ul: (p) => <ul className="my-2 list-disc space-y-1 pl-5 first:mt-0 last:mb-0" {...omitNode(p)} />,
  ol: (p) => <ol className="my-2 list-decimal space-y-1 pl-5 first:mt-0 last:mb-0" {...omitNode(p)} />,
  strong: (p) => <strong className="font-semibold text-fg" {...omitNode(p)} />,
  h1: (p) => <h3 className="mb-1 mt-3 text-base font-semibold first:mt-0" {...omitNode(p)} />,
  h2: (p) => <h3 className="mb-1 mt-3 text-base font-semibold first:mt-0" {...omitNode(p)} />,
  h3: (p) => <h4 className="mb-1 mt-3 text-[15px] font-semibold first:mt-0" {...omitNode(p)} />,
  a: (p) => <a className="text-accent underline underline-offset-2" target="_blank" rel="noreferrer noopener" {...omitNode(p)} />,
  code: (p) => <code className="rounded bg-line/60 px-1 py-0.5 font-mono text-[13px]" {...omitNode(p)} />,
  pre: (p) => <pre className="my-2 overflow-x-auto rounded-xl bg-line/40 p-3 text-[13px]" {...omitNode(p)} />,
  hr: () => <hr className="my-3 border-line" />,
  table: (p) => (
    <div className="my-3 overflow-hidden rounded-xl border border-line">
      <Table {...omitNode(p)} />
    </div>
  ),
  thead: (p) => <TableHeader {...omitNode(p)} />,
  tbody: (p) => <TableBody {...omitNode(p)} />,
  tr: (p) => <TableRow {...omitNode(p)} />,
  th: (p) => <TableHead {...omitNode(p)} />,
  td: (p) => <TableCell {...omitNode(p)} />,
};

function omitNode<T extends { node?: unknown }>(props: T): Omit<T, "node"> {
  const { node: _node, ...rest } = props;
  return rest;
}

/** Markdown (GFM) del agente: negritas, listas y tablas. Sin HTML crudo (react-markdown lo escapa). */
export function Markdown({ children }: { children: string } & Pick<ComponentProps<"div">, "className">) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </ReactMarkdown>
  );
}
