import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as ConfirmPrimitive from '@radix-ui/react-alert-dialog';
import * as MenuPrimitive from '@radix-ui/react-dropdown-menu';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { X } from 'lucide-react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, IconButton } from '../Button.jsx';

export function Dialog({
  trigger,
  title,
  description,
  children,
  presentation = 'dialog',
  dismissible = true,
  onCloseAutoFocus,
  ...props
}) {
  const { t } = useTranslation();
  return (
    <DialogPrimitive.Root {...props}>
      {trigger && (
        <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      )}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="mh-overlay" />
        <DialogPrimitive.Content
          className={`mh-dialog mh-${presentation}`}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={
            dismissible ? undefined : (event) => event.preventDefault()
          }
          onInteractOutside={
            dismissible ? undefined : (event) => event.preventDefault()
          }
          {...(!description && { 'aria-describedby': undefined })}
        >
          <div className="mh-card-header">
            <DialogPrimitive.Title className="text-section font-bold">
              {title}
            </DialogPrimitive.Title>
            {dismissible && (
              <DialogPrimitive.Close asChild>
                <IconButton label={t('ui.close')} variant="ghost">
                  <X size={18} aria-hidden="true" />
                </IconButton>
              </DialogPrimitive.Close>
            )}
          </div>
          {description && (
            <DialogPrimitive.Description className="text-muted">
              {description}
            </DialogPrimitive.Description>
          )}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
export function Drawer(props) {
  return <Dialog {...props} presentation="drawer" />;
}
export function ConfirmationDialog({
  trigger,
  title,
  description,
  onConfirm,
  confirmLabel,
  cancelLabel,
  destructive = false,
  ...props
}) {
  const { t } = useTranslation();
  return (
    <ConfirmPrimitive.Root {...props}>
      <ConfirmPrimitive.Trigger asChild>{trigger}</ConfirmPrimitive.Trigger>
      <ConfirmPrimitive.Portal>
        <ConfirmPrimitive.Overlay className="mh-overlay" />
        <ConfirmPrimitive.Content className="mh-dialog">
          <ConfirmPrimitive.Title className="text-section font-bold">
            {title}
          </ConfirmPrimitive.Title>
          <ConfirmPrimitive.Description className="mt-2 text-muted">
            {description}
          </ConfirmPrimitive.Description>
          <div className="mh-inline mt-4 justify-end">
            <ConfirmPrimitive.Cancel asChild>
              <Button>{cancelLabel ?? t('ui.cancel')}</Button>
            </ConfirmPrimitive.Cancel>
            <ConfirmPrimitive.Action asChild>
              <Button
                variant={destructive ? 'destructive' : 'primary'}
                onClick={onConfirm}
              >
                {confirmLabel ?? t('ui.confirm')}
              </Button>
            </ConfirmPrimitive.Action>
          </div>
        </ConfirmPrimitive.Content>
      </ConfirmPrimitive.Portal>
    </ConfirmPrimitive.Root>
  );
}
export function AlertDialog(props) {
  return <ConfirmationDialog {...props} destructive />;
}
export function Popover({
  trigger,
  label,
  children,
  align = 'start',
  ...props
}) {
  return (
    <PopoverPrimitive.Root {...props}>
      <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          aria-label={label}
          align={align}
          sideOffset={8}
          className="mh-popup"
        >
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
export function Tooltip({ trigger, children, delayDuration = 350 }) {
  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{trigger}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content sideOffset={6} className="mh-tooltip">
            {children}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
export function DropdownMenu({
  trigger,
  items,
  align = 'end',
  portalled = true,
  ...props
}) {
  const Container = portalled ? MenuPrimitive.Portal : Fragment;
  return (
    <MenuPrimitive.Root modal={false} {...props}>
      <MenuPrimitive.Trigger asChild>{trigger}</MenuPrimitive.Trigger>
      <Container>
        <MenuPrimitive.Content
          className="mh-popup mh-menu"
          align={align}
          sideOffset={6}
        >
          {items.map(({ id, label, disabled, onSelect }) => (
            <MenuPrimitive.Item
              key={id}
              disabled={disabled}
              onSelect={onSelect}
              className="mh-menu-item"
            >
              {label}
            </MenuPrimitive.Item>
          ))}
        </MenuPrimitive.Content>
      </Container>
    </MenuPrimitive.Root>
  );
}
