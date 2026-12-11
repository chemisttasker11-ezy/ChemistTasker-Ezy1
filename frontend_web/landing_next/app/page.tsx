import {Suspense} from 'react';
import HomeRouter, {HomeLoading} from '@/features/home/home-router';
export const metadata={alternates:{canonical:'/'} };
export default function Page(){return <Suspense fallback={<HomeLoading/>}><HomeRouter/></Suspense>;}
