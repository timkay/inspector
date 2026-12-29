# Building Inspector

Use Git, Python 3.12 or newer and Node 22 or newer. From this repository run

```sh
python3 build.py test
```

The builder fetches the framework revision in `nicotine.lock`. Set
`NICOTINE_REPOSITORY` to a local clone of the public Nicotine repository for
offline builds. To inspect real packages in the test harness, run
`node tests/apk.cjs /path/to/ordinary.apk /path/to/nicotine.apk`.

For a local Linux build, prepare a [Nicotine SDK checkout](https://github.com/timkay/nicotine/blob/main/docs/BUILD.md)
with a host scanner and prebuilt engine. Set `SDK` to its absolute path and
`NICOTINE_BUNDLE_SIGNING_KEY` to an authorized local signing key.

```sh
python3 build.py linux --prebuilt "$SDK"
```

The result is under `build/linux/inspector/`. Desktop and Android builds use
the platform names in the app manifest. Integration tests referenced in the
[format guide](apps/inspector/README.md) use the full Nicotine checkout.
