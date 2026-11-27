import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from '@radix-ui/react-slot';
import { cn } from '@/lib/utils';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';

const buttonStyles = cva(
  'inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-copper text-white hover:bg-[#7a3f2a]',
        secondary: 'border border-line bg-card text-ink hover:bg-paper',
        ghost: 'text-ink hover:bg-black/5',
        danger: 'bg-[#9c3b32] text-white hover:bg-[#823029]',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
);

export function Button({
  className,
  variant,
  asChild = false,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonStyles> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonStyles({ variant }), className)} {...props} />;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="font-medium text-ink">{label}</span>
      {children}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn('w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none ring-copper focus:ring-2', props.className)} />;
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn('min-h-28 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none ring-copper focus:ring-2', props.className)} />;
}

export function Notice({ tone = 'error', children }: { tone?: 'error' | 'info'; children: ReactNode }) {
  return <p className={cn('rounded-xl px-3 py-2 text-sm', tone === 'error' ? 'bg-red-50 text-red-900' : 'bg-[#f6efe4] text-ink')}>{children}</p>;
}
