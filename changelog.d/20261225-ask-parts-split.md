### Refactored — Ask PhotoCast's box, conversation, dock and plan view split into smaller parts

Four of the Ask screens' largest pieces (the question box, the conversation, the docked column and the
"Plan this" view) are now made of smaller named parts. Nothing you see or do changes. New tests pin what
the question box keeps: the letters you type while it is opening, your half-typed question, and focus
when you remove a suggestion chip.
