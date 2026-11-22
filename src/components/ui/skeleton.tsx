import { cn } from '@/lib/utils'

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("hw-skeleton", className)}
      {...props}
    />
  )
}

export { Skeleton }
