import subprocess, sys, os
here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, '..', 'public', 'assets')
for s in ('terrain.py', 'flora.py', 'props.py', 'icons.py'):
    subprocess.run([sys.executable, os.path.join(here, s), out], check=True, cwd=here)
