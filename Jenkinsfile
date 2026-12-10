pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
    }

    stages {
        stage('Clone Code') {
            steps {
                echo 'Fetching latest code from GitHub...'
                checkout scm
            }
        }

        stage('Build Docker Images') {
            steps {
                echo 'Building Docker images...'
                sh 'docker compose build'
            }
        }

        stage('Deploy Containers') {
            steps {
                echo 'Stopping old containers and starting new ones...'
                sh 'docker compose down'
                sh 'docker compose up -d'
            }
        }

        stage('Health Check') {
            steps {
                echo 'Checking backend and frontend health...'
                sh '''
                    for i in $(seq 1 24); do
                        if curl -sf http://localhost:5001/api/health > /dev/null; then
                            echo "Backend is healthy"
                            break
                        fi
                        echo "Waiting for backend... ($i/24)"
                        sleep 5
                        if [ "$i" = "24" ]; then
                            docker compose logs
                            exit 1
                        fi
                    done
                    curl -sf http://localhost:8082 > /dev/null && echo "Frontend is healthy"
                    docker ps
                '''
            }
        }
    }

    post {
        success {
            echo 'BUILD SUCCESSFUL. Hostel app is live at: http://localhost:8082'
        }
        failure {
            echo 'BUILD FAILED. Check the Console Output.'
        }
    }
}
