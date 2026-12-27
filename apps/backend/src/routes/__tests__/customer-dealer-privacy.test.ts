import type { Express } from 'express'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { db } from '../../db/index.js'
import { dealers, favorites, rentals } from '../../db/schema.js'
import { buildTestApp, loginAs, resetDb, seedFixtures } from '../../test/helpers.js'

/** Values that belong to the dealer and to staff. None may reach a customer. */
const PRIVATE_VALUES = {
  bankAccountName: 'PRIVATE-ACCOUNT-NAME',
  bankName: 'PRIVATE-BANK-NAME',
  bankIban: 'QA00PRIV0000000000000000099',
  totalRevenue: '987654321',
}

/** ID: PRIV-01..PRIV-03 — what customers may see about a dealer */
describe('Dealer details in customer answers', () => {
  let app: Express

  beforeAll(() => {
    app = buildTestApp()
  })

  afterEach(async () => {
    await resetDb()
  })

  async function customerWithRental() {
    const fixtures = await seedFixtures()
    await db.update(dealers).set({
      ...PRIVATE_VALUES,
      bankDetailsVerifiedAt: new Date(),
      contactPhone: '+97440001234',
      address: 'Salwa Road, Doha',
    })
    const vehicleId = fixtures.vehicles[0].id
    const [rental] = await db
      .insert(rentals)
      .values({
        customerId: fixtures.customer.id,
        dealerId: fixtures.dealer.dealerId,
        vehicleId,
        startDate: '2026-01-01',
        endDate: '2026-02-01',
        status: 'active',
        totalAmount: '1500',
        paymentStatus: 'completed',
      })
      .returning()
    await db.insert(favorites).values({ customerId: fixtures.customer.id, vehicleId })
    const { agent } = await loginAs(app, fixtures.customer.email, 'customer')
    return { agent, fixtures, vehicleId, rental }
  }

  it('PRIV-01: a rental names the dealer and how to reach them, and nothing else', async () => {
    const { agent, fixtures } = await customerWithRental()
    const res = await agent.get('/api/customer/rentals/details')
    expect(res.status).toBe(200)
    expect(res.body.items).toHaveLength(1)
    expect(res.body.items[0].dealer).toEqual({
      id: fixtures.dealer.dealerId,
      name: expect.any(String),
      contactPhone: '+97440001234',
      address: 'Salwa Road, Doha',
    })
  })

  it('PRIV-02: no customer page carries bank details or revenue of a dealer', async () => {
    const { agent, fixtures, vehicleId, rental } = await customerWithRental()
    const paths = [
      '/dashboard',
      '/vehicles',
      `/vehicles/${vehicleId}`,
      `/vehicles/${vehicleId}/reviews`,
      `/dealers/${fixtures.dealer.dealerId}/reviews`,
      '/rentals',
      '/rentals/details',
      `/rentals/${rental.id}/subscription`,
      `/rentals/${rental.id}/maintenance-requests`,
      `/rentals/${rental.id}/reviews`,
      '/favorites',
      '/favorites/vehicles',
      '/booking-requests',
      '/booking-requests/details',
      '/subscription',
      '/invoices',
      '/payment-methods',
      '/profile',
      '/profile/full',
      '/notifications',
      '/complaints',
      '/messages',
      '/messages/threads',
    ]
    for (const path of paths) {
      const res = await agent.get(`/api/customer${path}`)
      expect(res.status, path).toBeLessThan(500)
      const text = JSON.stringify(res.body)
      for (const value of Object.values(PRIVATE_VALUES)) {
        expect(text, path).not.toContain(value)
      }
      expect(text, path).not.toMatch(/"(bank\w*|totalRevenue|ownerUserId|planId)":/)
    }
  })

  it('PRIV-03: the dealer still sees their own bank details', async () => {
    const { fixtures } = await customerWithRental()
    const { agent } = await loginAs(app, fixtures.dealer.email, 'dealer')
    const res = await agent.get('/api/dealer/settings')
    expect(res.status).toBe(200)
    expect(res.body.bankIban).toBe(PRIVATE_VALUES.bankIban)
  })
})
