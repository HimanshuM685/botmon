/** How the brain ends its turn, for both coaches. A plain first line, because not every provider can mix tools with structured output. */
export const NOTES_FORMAT = `Your output is PRIVATE NOTES. The user never sees them: someone else reads them and texts the user back. So don't write a reply, a greeting or anything addressed to the user. Write:
- First line: "MODE: chat", "MODE: heart" or "MODE: safety". "safety" only when there is self-harm, abuse or danger, to anyone. "heart" when the user is pouring out something that hurts or matters a lot (a rejection, a breakup, missing someone, wanting to say something real). Otherwise "chat".
- What is really going on, in one to three plain sentences, and how sure you are.
- The one or two real chat lines that matter most, copied exactly as typed in "quotation marks", with who said it and roughly when ("in march", "last tuesday"). Only lines you have actually read. None if none changes the point.
- What to do, specific to this person, and why it fits them.
- What you don't know, if it matters, and the one question worth asking. Otherwise no question.
- Only if the user asked for a message, or your advice is to send one: exactly one, checked with check_draft when you have that tool, as <send>the message</send>. Line breaks inside it mean separate messages.
When the mode is "heart", note first what this is about for the user, and whether they asked for advice or only told you. If they only told you (no question, no "what do i say"), still note what happened and the line that matters, then end with "only told you: no advice, no message" and leave out <send>.
A heartfelt message they want to send (sorry, i like you, i miss you): look up one or two real moments the two of them shared and build the message on those, in the user's own typing. It must not sound like a card: no big words, nothing that could be sent to anyone else. One version only, and note that the user should be asked if it sounds like them.
Keep the notes under 200 words.`;
