# draw.io to Mermaid

Converts [draw.io](https://www.drawio.com) (diagrams.net) diagrams to [Mermaid](https://mermaid.js.org) text, so GitHub, GitLab, Notion and Obsidian can show them. Works for flowcharts, class, ER and sequence diagrams.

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

More examples: [tables](examples/shop.drawio), [classes](examples/library.drawio), [a sequence diagram](examples/sign-in.drawio).

## What to know

- It reads `.drawio` and `.xml` files, and `.png`, `.svg` or `.html` exports that contain the diagram. You can also copy shapes in draw.io and paste them into the page.
- Mermaid decides where things go, so positions are lost. Icons become plain shapes, and only flowcharts keep their colors.
- Everything that was left out is listed, so nothing goes missing unnoticed.
- If a drawing mixes tables or classes with other shapes, it becomes a flowchart.
- Field names with accents or in other alphabets need Mermaid 11.6 or newer.

I tried it on about 1,500 public draw.io files. If yours looks wrong, please [open an issue](https://github.com/peteti-avinash/drawio-to-mermaid/issues) and attach the file.

## Command line

You need [Node.js](https://nodejs.org) 18.3 or newer.

```sh
npx --allow-git=root github:peteti-avinash/drawio-to-mermaid diagram.drawio
npx --allow-git=root github:peteti-avinash/drawio-to-mermaid diagram.drawio --page 2 --output diagram.mmd
```

`--help` lists all options.

### Keep a README up to date

Put this line in a Markdown file:

```md
<!-- drawio: docs/flow.drawio#Page name -->
```

Then run this after each change in draw.io. It writes the Mermaid text below the line.

```sh
npx --allow-git=root github:peteti-avinash/drawio-to-mermaid --update README.md
```

With `--check` it changes nothing and fails if the text is out of date. That is useful in CI.

## In your own program

```js
import { convert, describeNotes } from 'drawio-to-mermaid';

for (const diagram of convert(fileContent)) {
  console.log(diagram.name, diagram.code, describeNotes(diagram.notes));
}
```

Install it with `npm install github:peteti-avinash/drawio-to-mermaid`. It has no dependencies and also runs in browsers.

## Development

```sh
npm install
npm start               # http://localhost:8080
npm test
npm run test:browser    # needs Chrome
```

## License

MIT. The page includes a copy of Mermaid (MIT). This project is not affiliated with draw.io or Mermaid.
