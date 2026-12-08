// The native nickname field supplies its reviewed value when the form is submitted.
export function submittedNickname(event: Event) {
  const { detail } = event as CustomEvent<{ value?: { nickname?: string } }>;
  return detail?.value?.nickname?.trim() || '';
}
