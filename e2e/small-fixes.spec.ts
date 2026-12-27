import { test, expect } from '@playwright/test';
import { signReviewToken, verifyReviewToken } from '../lib/reviewToken';

test.describe('Small fixes: /brand/test 404, headline, signed email review tokens', () => {
  test('/brand/test returns HTTP 404 while /brand/purina returns 200', async ({ request }) => {
    const missing = await request.get('/brand/test');
    expect(missing.status()).toBe(404);

    const valid = await request.get('/brand/purina');
    expect(valid.status()).toBe(200);
  });

  test('signed email review token verifies only for its matching sitterId', () => {
    const token = signReviewToken('sitter-123', 'Reviewer@Example.com');
    expect(verifyReviewToken(token, 'sitter-123')).toBe('reviewer@example.com');
    expect(verifyReviewToken(token, 'sitter-999')).toBeNull();
    expect(verifyReviewToken(`${token}tampered`, 'sitter-123')).toBeNull();
  });

  test('POST /api/petsitting/reviews rejects tampered review_token with 401 and accepts valid signed token', async ({ request }) => {
    const bad = await request.post('/api/petsitting/reviews', {
      data: {
        sitter_id: 'sitter-123',
        rating: 5,
        review_text: 'Wonderful care and daily photo updates!',
        owner_name: 'Alex',
        review_token: 'tampered.token',
      },
    });
    expect(bad.status()).toBe(401);

    // Valid token passes auth (and fails validation cleanly if review_text < 20 chars)
    const token = signReviewToken('sitter-123', 'alex@example.com');
    const shortBody = await request.post('/api/petsitting/reviews', {
      data: {
        sitter_id: 'sitter-123',
        rating: 5,
        review_text: 'Too short',
        owner_name: 'Alex',
        review_token: token,
      },
    });
    expect(shortBody.status()).toBe(400);
  });
});
