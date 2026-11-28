#!/bin/sh
# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

printf "go to http://localhost:8080\n"

busybox httpd -f -p 8080 -h "$PWD" || python3 -m http.server 8080 --bind 0.0.0.0
