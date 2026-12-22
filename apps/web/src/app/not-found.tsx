import { LinkButton } from '@/components/ui';

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-6 text-center">
      <div className="max-w-md">
        <h1 className="text-[26px] font-bold">This page does not exist</h1>
        <p className="mt-2 text-sm text-soft">The address is wrong, or the page has moved. Your records are not affected.</p>
        <LinkButton variant="primary" className="mt-5" href="/dashboard">Go to Home</LinkButton>
      </div>
    </main>
  );
}
