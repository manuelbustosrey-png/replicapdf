import os
import tempfile

# Debe ejecutarse antes de importar app.* para aislar los datos de prueba.
os.environ.setdefault("DATA_DIR", tempfile.mkdtemp(prefix="replicapdf-test-"))
