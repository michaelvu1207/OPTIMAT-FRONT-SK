<script lang="ts">
  import { Calendar, Popover } from 'bits-ui';
  import { parseDate, today, type DateValue } from '@internationalized/date';
  import { riderLanguage, t } from '$lib/riderLanguage';

  let { value, disabled, onSelect }: {
    value: string;
    disabled: boolean;
    onSelect: (date: string) => void;
  } = $props();

  let open = $state(false);
  let popup: HTMLDivElement | null = $state(null);
  let trigger: HTMLButtonElement | null = $state(null);
  let restoreFocus = true;
  let dayFormat = $derived(new Intl.NumberFormat($riderLanguage));
  const minDate = parseDate('0100-01-01');
  const maxDate = parseDate('9999-12-31');
  const monthButton = 'grid min-h-11 min-w-11 place-items-center rounded-md border border-border hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50';

  function select(date: DateValue | undefined) {
    if (!date) return;
    onSelect(date.toString());
    open = false;
  }

  function focusCalendarDay(event: Event) {
    const day = popup?.querySelector<HTMLButtonElement>('button[data-bits-day][tabindex="0"]');
    if (!day) return;
    event.preventDefault();
    day.focus();
  }
</script>

<Popover.Root bind:open onOpenChange={(opened) => { if (opened) restoreFocus = true; }}>
  <Popover.Trigger bind:ref={trigger} type="button" {disabled}
    class="min-h-11 rounded px-2 text-sm underline focus-visible:outline-2 focus-visible:outline-primary">
    {$t('Open calendar')}
  </Popover.Trigger>
  <Popover.Portal>
    <Popover.Content bind:ref={popup} sideOffset={6} collisionPadding={8} align="end" role="dialog" aria-label={$t('Travel date')}
      onOpenAutoFocus={focusCalendarDay}
      onInteractOutside={() => restoreFocus = false}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (restoreFocus) trigger?.focus({ preventScroll: true });
      }}
      class="z-50 max-h-[var(--bits-popover-content-available-height)] w-[min(20.5rem,calc(100vw-1rem))] overflow-auto rounded-lg border border-border bg-background p-2 text-foreground shadow-lg">
      <Calendar.Root type="single" value={value ? parseDate(value) : undefined}
        placeholder={value ? parseDate(value) : today('America/Los_Angeles')}
        minValue={minDate} maxValue={maxDate} onValueChange={select} calendarLabel={$t('Travel date')}
        locale={`${$riderLanguage}-u-ca-gregory`} weekdayFormat="short" preventDeselect>
        {#snippet children({ months, weekdays })}
          <Calendar.Header class="flex items-center justify-between gap-1">
            <Calendar.PrevButton>
              {#snippet child({ props })}
                <button {...props} class={monthButton} aria-label={$t('Previous month')}>
                  <span aria-hidden="true" dir="ltr" class="rtl:rotate-180">‹</span>
                </button>
              {/snippet}
            </Calendar.PrevButton>
            <Calendar.Heading>
              {#snippet child({ props, headingValue })}
                <div {...props} aria-hidden={undefined} aria-live="polite" aria-atomic="true"
                  class="text-center text-sm font-semibold">{headingValue}</div>
              {/snippet}
            </Calendar.Heading>
            <Calendar.NextButton>
              {#snippet child({ props })}
                <button {...props} class={monthButton} aria-label={$t('Next month')}>
                  <span aria-hidden="true" dir="ltr" class="rtl:rotate-180">›</span>
                </button>
              {/snippet}
            </Calendar.NextButton>
          </Calendar.Header>
          {#each months as month (month.value.toString())}
            <!-- The installed calendar handles Left and Right in chronological LTR order. -->
            <Calendar.Grid dir="ltr" class="mt-1 w-full table-fixed text-center">
              <Calendar.GridHead>
                <Calendar.GridRow>
                  {#each weekdays as weekday}
                    <Calendar.HeadCell class="py-1 text-xs font-medium">{weekday}</Calendar.HeadCell>
                  {/each}
                </Calendar.GridRow>
              </Calendar.GridHead>
              <Calendar.GridBody>
                {#each month.weeks as week}
                  <Calendar.GridRow>
                    {#each week as day (day.toString())}
                      <Calendar.Cell date={day} month={month.value}>
                        <Calendar.Day>
                          {#snippet child({ props, disabled: dayDisabled })}
                            <button {...props} type="button" disabled={dayDisabled} class="grid min-h-11 w-full cursor-pointer place-items-center rounded-md text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary data-[disabled]:cursor-default data-[disabled]:opacity-40 data-[selected]:bg-primary data-[selected]:text-primary-foreground">
                              {dayFormat.format(day.day)}
                            </button>
                          {/snippet}
                        </Calendar.Day>
                      </Calendar.Cell>
                    {/each}
                  </Calendar.GridRow>
                {/each}
              </Calendar.GridBody>
            </Calendar.Grid>
          {/each}
        {/snippet}
      </Calendar.Root>
      <Popover.Close type="button" class="mt-1 min-h-11 rounded px-2 text-sm underline focus-visible:outline-2 focus-visible:outline-primary">
        {$t('Close calendar')}
      </Popover.Close>
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>
