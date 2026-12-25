# draw.io to Mermaid

Converts [draw.io](https://www.drawio.com) (diagrams.net) diagrams to [Mermaid](https://mermaid.js.org) flowcharts and sequence diagrams, so that they show up in GitHub, GitLab, Notion or Obsidian, and changes to them can be read in a diff.

**[Open the converter](https://peteti-avinash.github.io/drawio-to-mermaid/)**: drop a file, copy the Mermaid text. It runs in your browser, and the file never leaves your computer.

![A flowchart in draw.io on the left, and the same flowchart drawn by Mermaid on the right](docs/example.png)

The same diagram, converted from [examples/order.drawio](examples/order.drawio) and drawn by GitHub:

<!-- drawio: examples/order.drawio -->
```mermaid
---
title: "Order process"
---
flowchart TD
  customer["Customer"]
  subgraph web_shop ["Web shop"]
    direction TB
    place_order("Place order")
    payment_accepted{"Payment<br/>accepted?"}
    try_another_card("Try another card")
  end
  orders[("Orders")]
  subgraph warehouse ["Warehouse"]
    direction LR
    in_stock{"In stock?"}
    order_from_supplier["Order from supplier"]
  end
  ship_parcel(["Ship parcel"])
  customer --> place_order
  place_order --> payment_accepted
  payment_accepted -->|"No"| try_another_card
  payment_accepted -->|"Yes"| in_stock
  try_another_card -.-> place_order
  orders ---|"save"| payment_accepted
  in_stock -->|"No"| order_from_supplier
  in_stock -->|"Yes"| ship_parcel
  order_from_supplier -.->|"delivered"| ship_parcel
  classDef c1 fill:#f5f5f5,stroke:#666666,color:#000
  class web_shop c1
  classDef c2 fill:#dae8fc,stroke:#6c8ebf,color:#000
  class place_order c2
  classDef c3 fill:#fff2cc,stroke:#d6b656,color:#000
  class payment_accepted,in_stock c3
  classDef c4 fill:#f8cecc,stroke:#b85450,color:#000
  class try_another_card c4
  classDef c5 fill:#d5e8d4,stroke:#82b366,color:#000
  class ship_parcel c5
```

And a sequence diagram, from [examples/sign-in.drawio](examples/sign-in.drawio):

<!-- drawio: examples/sign-in.drawio -->
```mermaid
---
title: "Sign in"
---
sequenceDiagram
  actor User
  participant Web_page as Web page
  participant Sign_in_service as Sign-in service
  participant Accounts
  User->>+Web_page: enter name and password
  Web_page->>+Sign_in_service: sign in
  Sign_in_service->>+Accounts: find account
  Accounts-->>-Sign_in_service: account
  Sign_in_service->>Sign_in_service: check password
  alt password is right
    Sign_in_service-->>Web_page: session
  else
    Sign_in_service-->>-Web_page: error
  end
  Note over Accounts: After five wrong passwords, the account is locked<br/>for an hour.
  Web_page-->>-User: start page, or a message
```

## What it can do

- **Any draw.io file**: `.drawio` and `.xml`, compressed or not, with several pages, and `.png`, `.svg` or `.html` exports that have a copy of the diagram in them. You can also select shapes in draw.io, copy them, and paste them into the page.
- **Shapes, arrows, labels, colors, containers and swimlanes.** Boxes that are only drawn around other shapes count as containers too.
- **Sequence diagrams**, with their lifelines, messages, activation bars, notes, and frames such as `alt`, `loop` and `opt`. Several of them on one page become several diagrams.
- **Drawings that are not perfect.** Arrows that look attached but are not are joined to the shape they point at. Loose texts like "Yes" and "No" become the label of their arrow, and a caption below an icon becomes its name.
- **It tells you what is missing.** A drawing can hold more than a Mermaid diagram. Everything that was left out or changed is listed by name, instead of going missing unnoticed.
- **Stable, readable text.** Ids come from the labels (`payment_accepted`, not `node17`), so a small change in the drawing is a small change in the text.
- **The same result every time**, also for large files, because it is a normal program and not a language model.

Mermaid decides by itself where things go, so positions are not kept. Tables and UML classes become one box with a line for each row, and icons become plain shapes. In sequence diagrams, all participants begin at the top, and colors are left out.

## Command line

Needs [Node.js](https://nodejs.org) 18.3 or newer. There is nothing to install:

```sh
npx github:peteti-avinash/drawio-to-mermaid diagram.drawio
npx github:peteti-avinash/drawio-to-mermaid diagram.drawio --page 2 --output diagram.mmd
npx github:peteti-avinash/drawio-to-mermaid diagram.drawio --markdown > diagram.md
```

`--help` lists all options.

### Keep the diagrams in a README up to date

Put a line like this in any Markdown file, with the path of the diagram and, if you like, the name of a page. If there are several diagrams on a page, add the number of the one you want, as in `#Page name (2)`.

```html
<!-- drawio: docs/flow.drawio#Page name -->
```

Then run this after each change in draw.io. It writes the Mermaid text below that line, and replaces it the next time:

```sh
npx github:peteti-avinash/drawio-to-mermaid --update README.md
```

With `--check` it changes nothing and fails if the text is out of date, which is useful in a CI job. The diagram at the top of this page is made this way.

## In your own program

```js
import { convert, describeNotes } from 'drawio-to-mermaid';

for (const diagram of convert(fileContent)) {
  console.log(diagram.name, diagram.type, diagram.code, describeNotes(diagram.notes));
}
```

`fileContent` is a string or a `Uint8Array`. The code has no dependencies and runs in browsers and in Node.js. Install it with `npm install github:peteti-avinash/drawio-to-mermaid`.

## Does it work with my diagram?

Flowcharts were tried on 818 public draw.io files with 1,080 pages:

- 945 pages became a flowchart. Every label and every arrow of these was either in the result or in the list of what was left out.
- Mermaid 13 drew all 945, and Mermaid 11.12 drew 944. The other one, with boxes inside boxes inside boxes, runs into a bug that Mermaid has fixed since.
- 59 pages were sequence diagrams, and 76 had nothing that fits in a flowchart, such as floor plans.

Sequence diagrams were checked with 232 other public files. These have 315 of them, with 4,066 arrows and lines:

- 3,812 became messages. Compared with draw.io's own viewer, 3 of these go to another lifeline, and 11 are at another place in the order.
- 85 arrows come from nowhere or go nowhere. Mermaid cannot draw that, so a note has their text.
- 76 are part of something else, such as the line between the two halves of an `alt` frame. The other 93 are in the list of what was left out.
- Every text was either in the result or in that list.
- Mermaid 10.9, 11.4, 11.12 and 13 drew all 315.

Some mistakes that these files showed were fixed on the way, so expect a little less from yours.

If something looks wrong with yours, please [open an issue](https://github.com/peteti-avinash/drawio-to-mermaid/issues) and attach the file, or a small part of it that shows the problem.

## Development

```sh
npm install
npm start               # the page on http://localhost:8080
npm test
npm run test:browser    # needs Chrome
```

There is no build step. The converter is in `src`: `read.js` opens the file, `cells.js` reads the shapes, `diagram.js` works out what belongs together, and `mermaid.js` writes the text. For sequence diagrams, `sequence.js` and `mermaid-sequence.js` do that.

## License

MIT. The page includes a copy of Mermaid (MIT) for the preview. This project is not affiliated with draw.io or Mermaid.
