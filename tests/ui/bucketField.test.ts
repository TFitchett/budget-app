import { describe, expect, it } from 'vitest';
import { BUCKET_INVALID, bucketProblem } from '../../src/ui/components/BucketField';

describe('bucketProblem', () => {
  it('says nothing for an empty field or a valid amount', () => {
    expect(bucketProblem('')).toBeNull();
    expect(bucketProblem('1,800')).toBeNull();
  });
  it('names the cap only for a well-formed amount above it', () => {
    expect(bucketProblem('100000')).toBe('Enter an amount up to $99,999.99.');
    expect(bucketProblem('100,000.00')).toBe('Enter an amount up to $99,999.99.');
  });
  it('asks for an amount when the commas are out of place', () => {
    expect(bucketProblem('1,2,3')).toBe(BUCKET_INVALID);
    expect(bucketProblem('18,00')).toBe(BUCKET_INVALID);
  });
});
