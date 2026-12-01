import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface Props {
  open: boolean;
  title: string;
  description: string;
  onClose: () => void;
  onConfirm: (pin: string) => void;
  busy?: boolean;
}

export default function PinDialog({ open, title, description, onClose, onConfirm, busy }: Props) {
  const [pin, setPin] = useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" data-testid="pin-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Input type="password" inputMode="numeric" placeholder="رمز التشغيل" value={pin} onChange={(e) => setPin(e.target.value)}
          data-testid="pin-input" className="num text-center tracking-[0.4em]" />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} data-testid="pin-cancel">إلغاء</Button>
          <Button disabled={!pin || busy} onClick={() => { onConfirm(pin); setPin(""); }} data-testid="pin-confirm">تأكيد</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
