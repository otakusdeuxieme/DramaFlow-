import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { PublicConfig, Product } from '../lib/types';

let configCache: PublicConfig | null = null;
let productsCache: Product[] | null = null;

export function useConfig() {
  const [config, setConfig] = useState<PublicConfig | null>(configCache);
  useEffect(() => {
    if (configCache) return;
    supabase.rpc('public_config').then(({ data }) => { configCache = data as PublicConfig; setConfig(configCache); });
  }, []);
  return config;
}

export function useProducts() {
  const [products, setProducts] = useState<Product[]>(productsCache ?? []);
  useEffect(() => {
    if (productsCache) return;
    supabase.from('products').select('*').eq('active', true).order('sort').then(({ data }) => {
      productsCache = (data as Product[]) ?? [];
      setProducts(productsCache);
    });
  }, []);
  return products;
}
