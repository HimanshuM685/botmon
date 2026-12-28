import Link from "next/link";
import { meaningOn } from "@/lib/ai/embed";
import { vectorsOn } from "@/lib/vector-store";

export const metadata = { title: "Privacy" };

const UPDATED = "28 December 2026";
const CONTACT = "hello@himanshum.com";

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-8 space-y-3">
      <h2 className="text-lg font-semibold text-fg">{title}</h2>
      {children}
    </section>
  );
}
const List = ({ children }: { children: React.ReactNode }) => <ul className="list-disc space-y-2 pl-5">{children}</ul>;
const B = ({ children }: { children: React.ReactNode }) => <strong className="font-medium text-fg">{children}</strong>;

/** Training terms changed in a way that matters? Raise TRAINING_VERSION (lib/training/consent.ts) so everyone is asked again. */
export default function Privacy() {
  // Read when the page is built: turning Qdrant or the embedding server on or off needs a deploy, which rebuilds it.
  const vectors = vectorsOn(), server = meaningOn();
  const contact = <a href={`mailto:${CONTACT}`} className="link">{CONTACT}</a>;
  return (
    <main className="mx-auto max-w-2xl px-5 py-16 sm:px-8">
      <Link href="/" className="text-lg font-semibold">botmon</Link>
      <h1 className="title mt-10">Privacy and data policy</h1>
      <p className="mt-2 text-sm text-muted">Last updated {UPDATED}</p>
      <div className="mt-8 space-y-10 leading-relaxed text-muted">
        <Section title="In short">
          <List>
            <li>We use your data to run botmon for you.</li>
            <li>We train our own models on it only if you switch that on. It is off by default.</li>
            <li>Training data is not labeled with who you are.</li>
            <li>We don&apos;t sell your data. You can export it or delete it any time.</li>
          </List>
        </Section>

        <Section title="What we collect">
          <List>
            <li><B>Your account:</B> your Google name, email and avatar.</li>
            <li><B>What you add:</B> people, notes, timeline items, goals, and the chats you upload, including the other person&apos;s messages.</li>
            <li><B>What botmon makes from it:</B> reads, scores, memories, a profile of you, and your coach conversations.</li>
            <li><B>What you change:</B> which items you edit, pin or delete.</li>
            <li><B>Your AI keys.</B></li>
          </List>
        </Section>

        <Section title="How we use it">
          <p>To show your reads, run the coach, remember what matters and keep your account working. Using it to train our models is separate, and only happens if you agree.</p>
        </Section>

        <Section id="training" title="Training our models (optional)">
          <p>We want to build botmon&apos;s own language and prediction models. If you switch on &ldquo;Help train botmon&rdquo;, we may use these to train and test them:</p>
          <List>
            <li>your chats, including ones already uploaded and the other person&apos;s messages</li>
            <li>your coach conversations</li>
            <li>reads, scores and memories the AI wrote, where the AI provider&apos;s terms allow it</li>
            <li>how you use and correct them: goals, memories and profile items you add or edit, and how many you remove</li>
          </List>
          <p><B>Not labeled with who you are.</B> Training data carries no name, email or account ID. Before use, we replace the names we know, phone numbers, emails, links, handles and long numbers with placeholders, and replace message times with the time since the chat began. Each set gets random IDs that we don&apos;t link to your account.</p>
          <p><B>What that can&apos;t do.</B> Automatic removal isn&apos;t perfect. A nickname, a place, a job or a story in a chat can get through and could still identify you or the other person. Only switch this on if you, and the people in your chats, would be okay with that.</p>
          <p><B>Never used for training:</B> your AI keys, email and avatar, the content of anything in your trash, and anything from people who haven&apos;t agreed.</p>
          <p><B>Changing your mind.</B> Switch it off in <Link href="/settings" className="link">Settings</Link> any time. From then on your data goes into no new training set. A set already prepared is deleted within 30 days of being made. A model that has already been trained can&apos;t unlearn what it was trained on.</p>
        </Section>

        <Section title="Who sees your chats">
          <p><B>Your AI provider.</B> When you run a read or talk to the coach, and while botmon works on them in the background, the chat, your timeline, your profile and your coach messages are sent to the AI provider whose key you added (Google, OpenAI, xAI, Groq, NVIDIA, or OpenRouter and the model hosts it uses), under that provider&apos;s terms.</p>
          <p><B>Us.</B> Nobody at botmon reads your chats. If you switched on training, people working on our models may look at samples with the names and contact details replaced as described above.</p>
          <p><B>Services we run on.</B> Our hosting and database providers store and process data for us.{vectors && " Qdrant, our vector database provider, stores the embeddings described below."} Google handles sign-in.</p>
        </Section>

        <Section title="How we store it">
          <p>Chats and API keys are encrypted with AES-256-GCM before being written to the database. botmon&apos;s server holds the key, because it has to read a chat to analyze it, so this is not end-to-end encryption. Reads, memories, notes and coach conversations are stored in the database without that extra encryption. AI keys are never sent back to your browser.</p>
          <p>To find small details in long chats, each stretch of a chat is also stored as keyed hashes of its words (searchable, not readable).</p>
          {vectors && (
            <p>So that things can be found by meaning, stretches of chat, timeline items and the names in them also get an embedding: a list of numbers describing what they mean. {server
              ? "To make and search these, the text, and what the coach looks up for you, are sent to an embedding server botmon runs itself. Those of names, and some older ones, are made with your own AI key when it can."
              : "They are made with your own AI key, when it can."} Embeddings are stored with Qdrant, with random IDs that link them to your account. No readable text is stored there, but embeddings can still hint at what a text was about, so we treat them as your personal data. They are erased within a day of what they were made from.</p>
          )}
        </Section>

        <Section title="Keeping and deleting">
          <p>We keep your data while you have an account. Anything you delete (a person, a chat, a read, a coach conversation, a timeline item, or your whole account) is hidden immediately and kept in the trash for 30 days so you can restore it. After that it is permanently erased, including your sign-in identity for a deleted account. AI keys are deleted immediately.</p>
        </Section>

        <Section title="Other people in your chats">
          <p>Only upload conversations you are part of. The other person&apos;s messages are their personal data too; treat them with care.</p>
          <p>If you think someone uploaded a chat with you in it, write to {contact} and ask us to remove it or keep it out of training. We may need details to find it.</p>
        </Section>

        <Section title="Your choices">
          <p>You can export all your data, change it, delete it, or switch training on or off from Settings. For anything else, including a question or complaint about your data, write to {contact}. Depending on where you live, you may also have the right to complain to your data protection authority.</p>
        </Section>

        <Section title="Age">
          <p>botmon is for people aged 18 and over. Don&apos;t upload chats with anyone under 18.</p>
        </Section>

        <Section title="Changes">
          <p>When this policy changes, we update the date at the top. If what training covers changes in a way that matters, we ask you again, and don&apos;t use your data for training until you agree.</p>
        </Section>
      </div>
    </main>
  );
}
