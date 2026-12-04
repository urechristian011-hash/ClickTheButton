#!/bin/bash
# Elastic Beanstalk's Node.js platform runs `npm install` then starts the
# app — it does not know this is a Next.js app that needs a build step
# first. This predeploy hook runs after dependencies are installed and
# before the app (re)starts, so `npm start` (next start) always has a
# fresh .next build to serve.
set -euo pipefail
cd /var/app/staging
npm run build
