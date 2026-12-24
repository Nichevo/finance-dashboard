import type { HoldingsPaste } from '../model/holdingsToGoogle';
import { list } from './format';
import { NotThereYet, PasteTable, planBlocks, span, ToEmpty, UntilThere } from './Paste';
import type { Session } from './session';

/** What was changed in the holdings table and isn't in the sheet yet, in blocks to copy and paste. */
export function HoldingChanges({ paste, session }: { paste: HoldingsPaste; session: Session }) {
  const { tab, blocks, empty, noRow, noColumn, noGrowth } = paste;
  const cells = blocks.reduce((n, b) => n + b.cells, 0) + empty.length;
  return (
    <section className="card plan-changes">
      {cells > 0 && <NotThereYet cells={cells} screen="Holdings" />}
      <PasteTable blocks={planBlocks(tab, blocks)} session={session} />
      <ToEmpty cells={empty} />
      {noRow.length > 0 && <p>Your sheet has no row for {list(noRow.map((m) => span(m)))}, so what you typed there only stays here until it has one.</p>}
      {noColumn.length > 0 && <p>Your sheet has no column for {list(noColumn)}, so what you typed there only stays here.</p>}
      {noGrowth.length > 0 && <p>Your sheet has no cell of its own for how much {list(noGrowth)} {noGrowth.length > 1 ? 'grow' : 'grows'}, so that only stays here.</p>}
      {cells > 0 && <UntilThere />}
    </section>
  );
}
