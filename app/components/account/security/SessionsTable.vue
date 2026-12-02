<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { SessionResponse } from '~/composables/queries/useSessions'

/**
 * Active-sessions table. Stateless + parent-driven: the page owns the query,
 * the revoke confirmation modal and the mutation; this component renders the
 * rows, badges the caller's current session, and emits `revoke` with a session
 * when its Revoke button is pressed. The current session has no revoke button
 * (use "sign out everywhere" / plain logout for that).
 *
 * At <sm the table reflows into a stacked list (WCAG 1.4.10) so the wide
 * date/IP columns cannot inflate documentElement.scrollWidth. Thead stays in
 * the DOM (sr-only on small screens) so column headers remain available to AT.
 *
 * The scroller is `relative` on purpose: `sr-only` spans are absolutely
 * positioned, and without a positioned scroller they escape its clip and
 * inflate documentElement.scrollWidth (the table's off-screen columns count).
 */

const props = defineProps<{
  sessions: SessionResponse[]
  loading?: boolean
  revokingId?: number | null
}>()

const emit = defineEmits<{
  revoke: [session: SessionResponse]
}>()

const { t } = useI18n()

const dateTimeFmt = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : dateTimeFmt.format(d)
}

const rows = computed(() => props.sessions)
</script>

<template>
  <div class="c-sessions-table relative w-full min-w-0 max-w-full overflow-x-auto">
    <table class="w-full text-sm text-left">
      <caption class="sr-only">
        {{ t('account.settings.security.sessions.caption') }}
      </caption>
      <thead class="border-b border-gray-200 dark:border-gray-800 max-sm:sr-only">
        <tr class="text-gray-600 dark:text-gray-400">
          <th
            scope="col"
            class="py-2 pr-4 font-medium"
          >
            {{ t('account.settings.security.sessions.device') }}
          </th>
          <th
            scope="col"
            class="py-2 pr-4 font-medium"
          >
            {{ t('account.settings.security.sessions.ip') }}
          </th>
          <th
            scope="col"
            class="py-2 pr-4 font-medium"
          >
            {{ t('account.settings.security.sessions.signedIn') }}
          </th>
          <th
            scope="col"
            class="py-2 pr-4 font-medium"
          >
            {{ t('account.settings.security.sessions.expires') }}
          </th>
          <th
            scope="col"
            class="py-2 font-medium text-right"
          >
            <span class="sr-only">{{ t('account.settings.security.sessions.actions') }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-if="loading && rows.length === 0"
        >
          <td
            colspan="5"
            class="py-4 text-gray-500"
          >
            {{ t('account.settings.security.sessions.loading') }}
          </td>
        </tr>
        <tr
          v-else-if="rows.length === 0"
        >
          <td
            colspan="5"
            class="py-4 text-gray-500"
          >
            {{ t('account.settings.security.sessions.empty') }}
          </td>
        </tr>
        <tr
          v-for="session in rows"
          v-else
          :key="session.id"
          class="border-b border-gray-100 dark:border-gray-900 last:border-0 max-sm:block max-sm:py-3"
        >
          <td class="py-3 pr-4 max-sm:block max-sm:w-full max-sm:py-1 max-sm:pr-0">
            <div class="flex min-w-0 max-w-xs items-center gap-2">
              <span class="min-w-0 truncate">
                {{ session.user_agent || t('account.settings.security.sessions.unknownDevice') }}
              </span>
              <!--
                Same pair the account nav already stepped off (finding A2):
                subtle primary is text-primary (green-700, #008236) on
                bg-primary/10 (#e5f3eb) = 4.32:1 at 10px. primary-800 clears
                it. Dark mode already uses primary-400; the `!` keeps that
                from being overridden by text-primary in the component class.
              -->
              <UBadge
                v-if="session.current"
                color="primary"
                variant="subtle"
                size="sm"
                class="shrink-0 text-primary-800! dark:text-primary-400!"
              >
                {{ t('account.settings.security.sessions.current') }}
              </UBadge>
            </div>
          </td>
          <td class="py-3 pr-4 text-gray-600 dark:text-gray-400 max-sm:block max-sm:w-full max-sm:py-1 max-sm:pr-0">
            <span class="mr-1 font-medium text-gray-500 sm:hidden">{{ t('account.settings.security.sessions.ip') }}:</span>
            <span class="break-all">{{ session.created_ip || '—' }}</span>
          </td>
          <td class="py-3 pr-4 text-gray-600 dark:text-gray-400 max-sm:block max-sm:w-full max-sm:py-1 max-sm:pr-0">
            <span class="mr-1 font-medium text-gray-500 sm:hidden">{{ t('account.settings.security.sessions.signedIn') }}:</span>
            {{ formatDate(session.created_at) }}
          </td>
          <td class="py-3 pr-4 text-gray-600 dark:text-gray-400 max-sm:block max-sm:w-full max-sm:py-1 max-sm:pr-0">
            <span class="mr-1 font-medium text-gray-500 sm:hidden">{{ t('account.settings.security.sessions.expires') }}:</span>
            {{ formatDate(session.expires_at) }}
          </td>
          <td class="py-3 text-right max-sm:block max-sm:w-full max-sm:py-2 max-sm:text-left">
            <UButton
              v-if="!session.current"
              color="error"
              variant="soft"
              size="sm"
              :loading="revokingId === session.id"
              :aria-label="t('account.settings.security.sessions.revokeLabel')"
              @click="emit('revoke', session)"
            >
              {{ t('account.settings.security.sessions.revoke') }}
            </UButton>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
