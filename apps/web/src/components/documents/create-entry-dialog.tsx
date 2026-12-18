"use client";

import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { createEntryErrorMessage, entryPrefillFromDocument } from "@/lib/documents/finance";
import type { DocumentItem } from "@/lib/documents/types";
import { EntryInputDtoStatusEnum, EntryInputDtoTypeEnum } from "@/lib/finance/types";
import { financeErrorMessage, useCreateFinanceEntries, useFinanceCategories, useFinanceCounterparties, useFinancePaymentMethods } from "@/lib/finance/queries";

interface Props {
  organizationId: string;
  /** Restaurante por defecto si el documento no tiene uno propio. */
  restaurantId: string;
  doc: DocumentItem;
  onClose: () => void;
  onCreated?: () => void;
}

/** Alta de un egreso de finanzas a partir de un documento (ticket o factura): el documento queda como comprobante. */
export function CreateEntryFromDocumentDialog({ organizationId, restaurantId, doc, onClose, onCreated }: Props) {
  const prefill = useMemo(() => entryPrefillFromDocument(doc, restaurantId), [doc, restaurantId]);
  const cats = useFinanceCategories(organizationId);
  const methods = useFinancePaymentMethods(organizationId);
  const cps = useFinanceCounterparties(organizationId);
  const create = useCreateFinanceEntries(organizationId);

  const expenseCats = (cats.data ?? []).filter((c) => c.type === "expense");
  const vendorMatch = prefill.vendor
    ? (cps.data ?? []).find((c) => [c.name, ...(c.aliases ?? [])].some((n) => n.trim().toLowerCase() === prefill.vendor.trim().toLowerCase()))
    : undefined;

  const [amount, setAmount] = useState(prefill.amount);
  const [date, setDate] = useState(prefill.date);
  const [description, setDescription] = useState(prefill.description);
  const [categoryId, setCategoryId] = useState("");
  const [methodId, setMethodId] = useState("");
  const [counterpartyId, setCounterpartyId] = useState<string | null>(null);
  const [status, setStatus] = useState<"paid" | "pending">("paid");
  const [error, setError] = useState<string | null>(null);

  const cp = counterpartyId ?? vendorMatch?.id ?? "";
  const valid = /^\d{1,12}(\.\d{1,2})?$/.test(amount) && !!date && !!categoryId && !!methodId;
  const targetRestaurant = prefill.restaurantId ?? restaurantId;

  function submit(ev: FormEvent) {
    ev.preventDefault();
    setError(null);
    create.mutate(
      {
        restaurant_id: targetRestaurant,
        entries: [
          {
            date,
            type: EntryInputDtoTypeEnum.Expense,
            amount,
            category_id: categoryId,
            payment_method_id: methodId,
            ...(cp ? { counterparty_id: cp } : {}),
            ...(description.trim() ? { description: description.trim() } : {}),
            status: status === "paid" ? EntryInputDtoStatusEnum.Paid : EntryInputDtoStatusEnum.Pending,
            receipt_media_id: doc.media_asset_id,
          },
        ],
      },
      {
        onSuccess: () => {
          toast.success("Movimiento creado con el documento como comprobante");
          onCreated?.();
          onClose();
        },
        onError: (e) => setError(createEntryErrorMessage(e, financeErrorMessage(e))),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <form onSubmit={submit} className="space-y-3">
          <DialogHeader>
            <DialogTitle>Crear movimiento de finanzas</DialogTitle>
            <DialogDescription>Egreso a partir de «{doc.title ?? doc.media.original_filename}»; el documento queda como comprobante.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <label className="space-y-1"><span className="block text-muted">Monto{prefill.currency ? ` (${prefill.currency})` : ""}</span>
              <Input aria-label="Monto" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="0.00" /></label>
            <label className="space-y-1"><span className="block text-muted">Fecha</span>
              <Input aria-label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
            <label className="space-y-1"><span className="block text-muted">Categoría</span>
              <NativeSelect aria-label="Categoría del movimiento" wrapperClassName="w-full" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
                <option value="">Elige una categoría</option>
                {expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </NativeSelect></label>
            <label className="space-y-1"><span className="block text-muted">Forma de pago</span>
              <NativeSelect aria-label="Forma de pago" wrapperClassName="w-full" value={methodId} onChange={(e) => setMethodId(e.target.value)} required>
                <option value="">Elige una forma de pago</option>
                {(methods.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </NativeSelect></label>
            <label className="space-y-1"><span className="block text-muted">Proveedor{prefill.vendor && !vendorMatch ? ` (del documento: ${prefill.vendor})` : ""}</span>
              <NativeSelect aria-label="Proveedor" wrapperClassName="w-full" value={cp} onChange={(e) => setCounterpartyId(e.target.value)}>
                <option value="">Sin proveedor</option>
                {(cps.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </NativeSelect></label>
            <label className="space-y-1"><span className="block text-muted">Estado</span>
              <NativeSelect aria-label="Estado del pago" wrapperClassName="w-full" value={status} onChange={(e) => setStatus(e.target.value as "paid" | "pending")}>
                <option value="paid">Pagado</option><option value="pending">Pendiente</option>
              </NativeSelect></label>
          </div>
          <label className="block space-y-1 text-sm"><span className="block text-muted">Descripción</span>
            <Input aria-label="Descripción" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} /></label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={!valid || create.isPending}>Crear movimiento</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
