import { GuideBusinessContactEditor } from "./GuideApplication.tsx";

export default function GuideBusinessContactPage({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  return (
    <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <button
        className="mb-5 text-sm font-semibold text-teal-900 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
        onClick={() => onNavigate("/guide/application")}
        type="button"
      >
        Back to guide profile
      </button>
      <section className="rounded-3xl bg-white p-6 shadow-sm sm:p-10">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-800">
          Guide workspace
        </p>
        <h1 className="mt-2 text-3xl font-bold text-stone-900">Business contact settings</h1>
        <p className="mt-3 max-w-2xl leading-7 text-stone-600">
          Choose whether and when tourists can see the separate business contact details you add
          here. Your account email and private phone number are not copied into these settings.
        </p>
        <GuideBusinessContactEditor />
      </section>
    </main>
  );
}
